#include "NesCoreWrapper.h"

#include <algorithm>
#include <atomic>
#include <cctype>
#include <cmath>
#include <cstdarg>
#include <cstdio>
#include <cstring>
#include <dlfcn.h>
#include <map>
#include <mutex>
#include <string>
#include <sys/stat.h>
#include <vector>

extern "C" {
#include "libretro.h"
}

namespace {

constexpr size_t kAudioRingFrames = 16384; // stereo frames (~341ms at 48kHz)
constexpr size_t kAudioRingMask = kAudioRingFrames - 1;

struct LibretroCore {
    std::string path;
    void *handle = nullptr;
    std::string name;
    bool initialized = false;

    void (*retro_init)(void) = nullptr;
    void (*retro_deinit)(void) = nullptr;
    void (*retro_set_environment)(retro_environment_t) = nullptr;
    void (*retro_set_video_refresh)(retro_video_refresh_t) = nullptr;
    void (*retro_set_audio_sample)(retro_audio_sample_t) = nullptr;
    void (*retro_set_audio_sample_batch)(retro_audio_sample_batch_t) = nullptr;
    void (*retro_set_input_poll)(retro_input_poll_t) = nullptr;
    void (*retro_set_input_state)(retro_input_state_t) = nullptr;
    void (*retro_get_system_info)(struct retro_system_info *) = nullptr;
    void (*retro_get_system_av_info)(struct retro_system_av_info *) = nullptr;
    void (*retro_set_controller_port_device)(unsigned, unsigned) = nullptr;
    void (*retro_reset)(void) = nullptr;
    void (*retro_run)(void) = nullptr;
    size_t (*retro_serialize_size)(void) = nullptr;
    bool (*retro_serialize)(void *, size_t) = nullptr;
    bool (*retro_unserialize)(const void *, size_t) = nullptr;
    bool (*retro_load_game)(const struct retro_game_info *) = nullptr;
    void (*retro_unload_game)(void) = nullptr;
    void *(*retro_get_memory_data)(unsigned) = nullptr;
    size_t (*retro_get_memory_size)(unsigned) = nullptr;
};

std::mutex g_coreMutex;
std::mutex g_frameMutex;

std::map<NesSystemType, std::string> g_systemCorePaths;
std::map<std::string, LibretroCore *> g_loadedCores;
LibretroCore *g_activeCore = nullptr;

bool g_loaded = false;
NesSystemType g_activeSystem = NES_SYSTEM_NES;
std::string g_systemDir;

// Lock-free controller masks (combined with OR + SOCD cleaning)
// g_touchLatch ensures ultra-brief taps/slides (<16ms on 120Hz screens) are never dropped between 60Hz frames.
std::atomic<uint16_t> g_touchPad{0};
std::atomic<uint16_t> g_touchLatch{0};
std::atomic<uint16_t> g_hwPad{0};
std::atomic<uint64_t> g_frameCounter{0};

// Video framebuffer (RGBA8888, up to 640x480)
uint8_t g_frameRgba[NES_MAX_WIDTH * NES_MAX_HEIGHT * 4];
int g_frameWidth = 256;
int g_frameHeight = 224;
bool g_hasFrame = false;
enum retro_pixel_format g_pixelFormat = RETRO_PIXEL_FORMAT_0RGB1555;
unsigned g_rotation = 0; // 0=0deg, 1=90deg CCW, 2=180deg, 3=270deg CCW
constexpr int kOutputSampleRate = 48000;
double g_coreSampleRate = 48000.0;
double g_resamplePhase = 0.0;
int16_t g_lastSrcL = 0;
int16_t g_lastSrcR = 0;
double g_fps = 60.0;
float g_aspectRatio = 4.0f / 3.0f;

// Lock-free SPSC stereo audio ring buffer
int16_t g_audioRing[kAudioRingFrames * 2];
std::atomic<size_t> g_audioWrite{0};
std::atomic<size_t> g_audioRead{0};

void quiet_retro_log(enum retro_log_level /*level*/, const char * /*fmt*/, ...) {
    // Intentionally silent in production / batch testing to avoid log flooding
}

bool file_exists_on_disk(const char *path) {
    if (!path || !*path) return false;
    struct stat st{};
    return stat(path, &st) == 0 && S_ISREG(st.st_mode);
}

std::string lowercase_ext(const char *path) {
    if (!path) return "";
    std::string s(path);
    auto dot = s.find_last_of('.');
    if (dot == std::string::npos) return "";
    std::string ext = s.substr(dot + 1);
    for (auto &c : ext) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    return ext;
}

float default_aspect_for_system(NesSystemType sys) {
    switch (sys) {
        case NES_SYSTEM_GBA:    return 240.0f / 160.0f; // 3:2 (1.5)
        case NES_SYSTEM_GBC:
        case NES_SYSTEM_GB:     return 160.0f / 144.0f; // 10:9 (1.111)
        case NES_SYSTEM_SNES:
        case NES_SYSTEM_MD:
        case NES_SYSTEM_NES:
        case NES_SYSTEM_ARCADE:
        default:                return 4.0f / 3.0f;     // 4:3 (1.333)
    }
}

inline uint16_t sanitize_socd(uint16_t raw) {
    if ((raw & NES_BTN_LEFT) && (raw & NES_BTN_RIGHT)) {
        raw &= ~(NES_BTN_LEFT | NES_BTN_RIGHT);
    }
    if ((raw & NES_BTN_UP) && (raw & NES_BTN_DOWN)) {
        raw &= ~(NES_BTN_UP | NES_BTN_DOWN);
    }
    return raw;
}

inline uint16_t compute_effective_pad() {
    uint16_t raw = sanitize_socd(g_touchPad.load(std::memory_order_relaxed) |
                                 g_touchLatch.load(std::memory_order_relaxed) |
                                 g_hwPad.load(std::memory_order_relaxed));
    uint64_t f = g_frameCounter.load(std::memory_order_relaxed);
    // 15 Hz turbo duty cycle (2 frames ON, 2 frames OFF at 60Hz)
    bool turboHigh = ((f & 3u) < 2u);
    if ((raw & NES_BTN_TURBO_A) && turboHigh) {
        raw |= NES_BTN_A;
    }
    if ((raw & NES_BTN_TURBO_B) && turboHigh) {
        raw |= NES_BTN_B;
    }
    return raw;
}

void push_resampled_raw(const int16_t *data, size_t frames) {
    if (!data || frames == 0) return;
    size_t w = g_audioWrite.load(std::memory_order_relaxed);
    size_t r = g_audioRead.load(std::memory_order_acquire);
    size_t buffered = w - r;
    if (buffered + frames > 4096) {
        size_t advance = (buffered + frames) - 2048;
        if (advance > buffered) advance = buffered;
        g_audioRead.store(r + advance, std::memory_order_release);
        r += advance;
    }
    size_t freeSpace = kAudioRingFrames - (w - r);
    if (frames > freeSpace) frames = freeSpace;

    for (size_t i = 0; i < frames; ++i) {
        size_t idx = ((w + i) & kAudioRingMask) * 2;
        g_audioRing[idx] = data[i * 2];
        g_audioRing[idx + 1] = data[i * 2 + 1];
    }
    g_audioWrite.store(w + frames, std::memory_order_release);
}

void push_audio_frames(const int16_t *data, size_t frames) {
    if (!data || frames == 0) return;
    double inRate = g_coreSampleRate > 8000.0 ? g_coreSampleRate : 48000.0;
    if (std::abs(inRate - static_cast<double>(kOutputSampleRate)) < 100.0) {
        push_resampled_raw(data, frames);
        g_lastSrcL = data[(frames - 1) * 2];
        g_lastSrcR = data[(frames - 1) * 2 + 1];
        return;
    }
    // Linear resampling from arbitrary core rate (e.g. 32040 SNES, 32768 GBA, 131072 GB/GBC, 44100 MD) to 48000 Hz
    const double step = inRate / static_cast<double>(kOutputSampleRate);
    int16_t outBuf[2048 * 2];
    size_t outCount = 0;
    double pos = g_resamplePhase;
    const double limit = static_cast<double>(frames);

    while (pos < limit) {
        int idx0 = static_cast<int>(pos) - 1;
        int idx1 = idx0 + 1;
        double frac = pos - static_cast<double>(idx1);
        if (frac < 0.0) {
            frac += 1.0;
        }
        int16_t l0 = (idx0 < 0) ? g_lastSrcL : data[idx0 * 2];
        int16_t r0 = (idx0 < 0) ? g_lastSrcR : data[idx0 * 2 + 1];
        int16_t l1 = (idx1 < static_cast<int>(frames)) ? data[idx1 * 2] : data[(frames - 1) * 2];
        int16_t r1 = (idx1 < static_cast<int>(frames)) ? data[idx1 * 2 + 1] : data[(frames - 1) * 2 + 1];

        outBuf[outCount * 2]     = static_cast<int16_t>(l0 + (l1 - l0) * frac);
        outBuf[outCount * 2 + 1] = static_cast<int16_t>(r0 + (r1 - r0) * frac);
        outCount++;
        if (outCount == 2048) {
            push_resampled_raw(outBuf, outCount);
            outCount = 0;
        }
        pos += step;
    }
    if (outCount > 0) {
        push_resampled_raw(outBuf, outCount);
    }
    g_resamplePhase = pos - limit;
    g_lastSrcL = data[(frames - 1) * 2];
    g_lastSrcR = data[(frames - 1) * 2 + 1];
}

// --- libretro callbacks ---

bool on_environment(unsigned cmd, void *data) {
    switch (cmd) {
        case RETRO_ENVIRONMENT_SET_PIXEL_FORMAT: {
            if (!data) return false;
            auto fmt = *reinterpret_cast<enum retro_pixel_format *>(data);
            if (fmt == RETRO_PIXEL_FORMAT_XRGB8888 ||
                fmt == RETRO_PIXEL_FORMAT_RGB565 ||
                fmt == RETRO_PIXEL_FORMAT_0RGB1555) {
                g_pixelFormat = fmt;
                return true;
            }
            return false;
        }
        case RETRO_ENVIRONMENT_SET_ROTATION: {
            if (!data) return false;
            g_rotation = (*reinterpret_cast<const unsigned *>(data)) & 3u;
            return true;
        }
        case RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY:
        case RETRO_ENVIRONMENT_GET_SAVE_DIRECTORY:
        case RETRO_ENVIRONMENT_GET_CONTENT_DIRECTORY: {
            if (!data) return false;
            *reinterpret_cast<const char **>(data) = g_systemDir.empty() ? "." : g_systemDir.c_str();
            return true;
        }
        case RETRO_ENVIRONMENT_GET_CAN_DUPE: {
            if (!data) return false;
            *reinterpret_cast<bool *>(data) = true;
            return true;
        }
        case RETRO_ENVIRONMENT_GET_OVERSCAN: {
            if (!data) return false;
            *reinterpret_cast<bool *>(data) = false;
            return true;
        }
        case RETRO_ENVIRONMENT_GET_LOG_INTERFACE: {
            if (!data) return false;
            auto *cb = reinterpret_cast<struct retro_log_callback *>(data);
            cb->log = quiet_retro_log;
            return true;
        }
        case RETRO_ENVIRONMENT_GET_CORE_OPTIONS_VERSION: {
            if (!data) return false;
            *reinterpret_cast<unsigned *>(data) = 0;
            return true;
        }
        case RETRO_ENVIRONMENT_GET_VARIABLE: {
            auto *var = reinterpret_cast<struct retro_variable *>(data);
            if (!var || !var->key) return false;
            const char *k = var->key;
            // FCEUmm defaults
            if (std::strcmp(k, "fceumm_sndquality") == 0) { var->value = "Low"; return true; }
            if (std::strcmp(k, "fceumm_overscan_h_left") == 0 ||
                std::strcmp(k, "fceumm_overscan_h_right") == 0) { var->value = "0"; return true; }
            if (std::strcmp(k, "fceumm_overscan_v_top") == 0 ||
                std::strcmp(k, "fceumm_overscan_v_bottom") == 0) { var->value = "8"; return true; }
            if (std::strcmp(k, "fceumm_nospritelimit") == 0) { var->value = "enabled"; return true; }
            if (std::strcmp(k, "fceumm_palette") == 0) { var->value = "default"; return true; }
            // mGBA defaults (built-in HLE BIOS, clean crisp LCD colors)
            if (std::strcmp(k, "mgba_use_bios") == 0) { var->value = "OFF"; return true; }
            if (std::strcmp(k, "mgba_skip_bios") == 0) { var->value = "ON"; return true; }
            if (std::strcmp(k, "mgba_gb_model") == 0) { var->value = "Autodetect"; return true; }
            if (std::strcmp(k, "mgba_sgb_borders") == 0) { var->value = "OFF"; return true; }
            if (std::strcmp(k, "mgba_color_correction") == 0) { var->value = "OFF"; return true; }
            // Genesis Plus GX defaults
            if (std::strcmp(k, "genesis_plus_gx_system_hw") == 0) { var->value = "auto"; return true; }
            if (std::strcmp(k, "genesis_plus_gx_bios") == 0) { var->value = "disabled"; return true; }
            if (std::strcmp(k, "genesis_plus_gx_ym2413") == 0) { var->value = "auto"; return true; }
            // FBNeo defaults
            if (std::strcmp(k, "fbneo-samplerate") == 0) { var->value = "48000"; return true; }
            if (std::strcmp(k, "fbneo-frameskip-type") == 0) { var->value = "disabled"; return true; }
            if (std::strcmp(k, "fbneo-vertical-mode") == 0) { var->value = "disabled"; return true; }
            var->value = nullptr;
            return false;
        }
        case RETRO_ENVIRONMENT_GET_VARIABLE_UPDATE: {
            if (!data) return false;
            *reinterpret_cast<bool *>(data) = false;
            return true;
        }
        case RETRO_ENVIRONMENT_SET_GEOMETRY: {
            if (!data) return false;
            const auto *geom = reinterpret_cast<const struct retro_game_geometry *>(data);
            if (geom->aspect_ratio > 0.1f) {
                g_aspectRatio = geom->aspect_ratio;
            } else if (geom->base_width > 0 && geom->base_height > 0) {
                g_aspectRatio = static_cast<float>(geom->base_width) / static_cast<float>(geom->base_height);
            }
            return true;
        }
        case RETRO_ENVIRONMENT_SET_SYSTEM_AV_INFO: {
            if (!data) return false;
            const auto *av = reinterpret_cast<const struct retro_system_av_info *>(data);
            if (av->timing.sample_rate > 8000.0) {
                g_coreSampleRate = av->timing.sample_rate;
            }
            if (av->timing.fps > 10.0) {
                g_fps = av->timing.fps;
            }
            if (av->geometry.aspect_ratio > 0.1f) {
                g_aspectRatio = av->geometry.aspect_ratio;
            }
            return true;
        }
        case RETRO_ENVIRONMENT_GET_INPUT_BITMASKS: {
            return true;
        }
        case RETRO_ENVIRONMENT_SET_INPUT_DESCRIPTORS:
        case RETRO_ENVIRONMENT_SET_CONTROLLER_INFO:
        case RETRO_ENVIRONMENT_SET_SUPPORT_ACHIEVEMENTS:
        case RETRO_ENVIRONMENT_SET_MEMORY_MAPS:
        case RETRO_ENVIRONMENT_SET_SUBSYSTEM_INFO:
        case RETRO_ENVIRONMENT_SET_PERFORMANCE_LEVEL:
        case RETRO_ENVIRONMENT_SET_VARIABLES:
        case RETRO_ENVIRONMENT_SET_CORE_OPTIONS:
        case RETRO_ENVIRONMENT_SET_CORE_OPTIONS_INTL:
        case RETRO_ENVIRONMENT_SET_CORE_OPTIONS_DISPLAY:
        case RETRO_ENVIRONMENT_SET_SERIALIZATION_QUIRKS: {
            return true;
        }
        default:
            return false;
    }
}

inline void decode_pixel(const uint8_t *rowBase, unsigned x, uint8_t &r, uint8_t &g, uint8_t &b) {
    if (g_pixelFormat == RETRO_PIXEL_FORMAT_XRGB8888) {
        uint32_t p = reinterpret_cast<const uint32_t *>(rowBase)[x];
        r = static_cast<uint8_t>((p >> 16) & 0xFF);
        g = static_cast<uint8_t>((p >> 8) & 0xFF);
        b = static_cast<uint8_t>(p & 0xFF);
    } else if (g_pixelFormat == RETRO_PIXEL_FORMAT_RGB565) {
        uint16_t p = reinterpret_cast<const uint16_t *>(rowBase)[x];
        r = static_cast<uint8_t>(((p >> 11) & 0x1F) * 255 / 31);
        g = static_cast<uint8_t>(((p >> 5) & 0x3F) * 255 / 63);
        b = static_cast<uint8_t>((p & 0x1F) * 255 / 31);
    } else {
        // RETRO_PIXEL_FORMAT_0RGB1555
        uint16_t p = reinterpret_cast<const uint16_t *>(rowBase)[x];
        r = static_cast<uint8_t>(((p >> 10) & 0x1F) * 255 / 31);
        g = static_cast<uint8_t>(((p >> 5) & 0x1F) * 255 / 31);
        b = static_cast<uint8_t>((p & 0x1F) * 255 / 31);
    }
}

void on_video_refresh(const void *data, unsigned width, unsigned height, size_t pitch) {
    if (!data || width == 0 || height == 0) return;

    const unsigned rot = g_rotation;
    unsigned outW = (rot == 1 || rot == 3) ? height : width;
    unsigned outH = (rot == 1 || rot == 3) ? width : height;

    // Clamp safely within max RGBA buffer (subsample 2x only if core ever emits >640x480)
    unsigned stepX = 1;
    unsigned stepY = 1;
    while (outW / stepX > NES_MAX_WIDTH) stepX *= 2;
    while (outH / stepY > NES_MAX_HEIGHT) stepY *= 2;

    unsigned finalW = std::min<unsigned>(NES_MAX_WIDTH, outW / stepX);
    unsigned finalH = std::min<unsigned>(NES_MAX_HEIGHT, outH / stepY);
    if (finalW == 0 || finalH == 0) return;

    std::lock_guard<std::mutex> lock(g_frameMutex);
    g_frameWidth = static_cast<int>(finalW);
    g_frameHeight = static_cast<int>(finalH);

    const auto *srcBytes = reinterpret_cast<const uint8_t *>(data);

    if (rot == 0 && stepX == 1 && stepY == 1) {
        // Fast path: 0-degree unscaled blit
        for (unsigned y = 0; y < finalH; ++y) {
            const uint8_t *rowBase = srcBytes + y * pitch;
            uint8_t *dstRow = g_frameRgba + (y * finalW * 4);
            for (unsigned x = 0; x < finalW; ++x) {
                uint8_t r, g, b;
                decode_pixel(rowBase, x, r, g, b);
                dstRow[x * 4 + 0] = r;
                dstRow[x * 4 + 1] = g;
                dstRow[x * 4 + 2] = b;
                dstRow[x * 4 + 3] = 0xFF;
            }
        }
    } else {
        for (unsigned dy = 0; dy < finalH; ++dy) {
            uint8_t *dstRow = g_frameRgba + (dy * finalW * 4);
            unsigned oy = dy * stepY;
            for (unsigned dx = 0; dx < finalW; ++dx) {
                unsigned ox = dx * stepX;
                unsigned sx = 0, sy = 0;
                switch (rot) {
                    case 0: sx = ox; sy = oy; break;
                    case 1: sx = width - 1 - oy; sy = ox; break;                 // 90 deg CCW
                    case 2: sx = width - 1 - ox; sy = height - 1 - oy; break;    // 180 deg
                    case 3: sx = oy; sy = height - 1 - ox; break;                // 270 deg CCW (90 CW)
                }
                if (sx >= width) sx = width - 1;
                if (sy >= height) sy = height - 1;
                uint8_t r, g, b;
                decode_pixel(srcBytes + sy * pitch, sx, r, g, b);
                dstRow[dx * 4 + 0] = r;
                dstRow[dx * 4 + 1] = g;
                dstRow[dx * 4 + 2] = b;
                dstRow[dx * 4 + 3] = 0xFF;
            }
        }
    }
    g_hasFrame = true;
}

void on_audio_sample(int16_t left, int16_t right) {
    int16_t pair[2] = {left, right};
    push_audio_frames(pair, 1);
}

size_t on_audio_sample_batch(const int16_t *data, size_t frames) {
    push_audio_frames(data, frames);
    return frames;
}

void on_input_poll(void) {
    // Atomic masks are updated live by native touch & hardware controllers
}

int16_t on_input_state(unsigned port, unsigned device, unsigned index, unsigned id) {
    if (port != 0 || index != 0) {
        return 0;
    }
    if (device != RETRO_DEVICE_JOYPAD && (device & 0xFFu) != RETRO_DEVICE_JOYPAD) {
        return 0;
    }
    uint16_t pad = compute_effective_pad();
    if (id == RETRO_DEVICE_ID_JOYPAD_MASK) {
        int16_t mask = 0;
        if (pad & NES_BTN_B)      mask |= (1 << RETRO_DEVICE_ID_JOYPAD_B);
        if (pad & NES_BTN_Y)      mask |= (1 << RETRO_DEVICE_ID_JOYPAD_Y);
        if (pad & NES_BTN_SELECT) mask |= (1 << RETRO_DEVICE_ID_JOYPAD_SELECT);
        if (pad & NES_BTN_START)  mask |= (1 << RETRO_DEVICE_ID_JOYPAD_START);
        if (pad & NES_BTN_UP)     mask |= (1 << RETRO_DEVICE_ID_JOYPAD_UP);
        if (pad & NES_BTN_DOWN)   mask |= (1 << RETRO_DEVICE_ID_JOYPAD_DOWN);
        if (pad & NES_BTN_LEFT)   mask |= (1 << RETRO_DEVICE_ID_JOYPAD_LEFT);
        if (pad & NES_BTN_RIGHT)  mask |= (1 << RETRO_DEVICE_ID_JOYPAD_RIGHT);
        if (pad & NES_BTN_A)      mask |= (1 << RETRO_DEVICE_ID_JOYPAD_A);
        if (pad & NES_BTN_X)      mask |= (1 << RETRO_DEVICE_ID_JOYPAD_X);
        if (pad & NES_BTN_L)      mask |= (1 << RETRO_DEVICE_ID_JOYPAD_L);
        if (pad & NES_BTN_R)      mask |= (1 << RETRO_DEVICE_ID_JOYPAD_R);
        if (pad & NES_BTN_L2)     mask |= (1 << RETRO_DEVICE_ID_JOYPAD_L2);
        if (pad & NES_BTN_R2)     mask |= (1 << RETRO_DEVICE_ID_JOYPAD_R2);
        return mask;
    }
    switch (id) {
        case RETRO_DEVICE_ID_JOYPAD_B:      return (pad & NES_BTN_B) ? 1 : 0;
        case RETRO_DEVICE_ID_JOYPAD_Y:      return (pad & NES_BTN_Y) ? 1 : 0;
        case RETRO_DEVICE_ID_JOYPAD_SELECT: return (pad & NES_BTN_SELECT) ? 1 : 0;
        case RETRO_DEVICE_ID_JOYPAD_START:  return (pad & NES_BTN_START) ? 1 : 0;
        case RETRO_DEVICE_ID_JOYPAD_UP:     return (pad & NES_BTN_UP) ? 1 : 0;
        case RETRO_DEVICE_ID_JOYPAD_DOWN:   return (pad & NES_BTN_DOWN) ? 1 : 0;
        case RETRO_DEVICE_ID_JOYPAD_LEFT:   return (pad & NES_BTN_LEFT) ? 1 : 0;
        case RETRO_DEVICE_ID_JOYPAD_RIGHT:  return (pad & NES_BTN_RIGHT) ? 1 : 0;
        case RETRO_DEVICE_ID_JOYPAD_A:      return (pad & NES_BTN_A) ? 1 : 0;
        case RETRO_DEVICE_ID_JOYPAD_X:      return (pad & NES_BTN_X) ? 1 : 0;
        case RETRO_DEVICE_ID_JOYPAD_L:      return (pad & NES_BTN_L) ? 1 : 0;
        case RETRO_DEVICE_ID_JOYPAD_R:      return (pad & NES_BTN_R) ? 1 : 0;
        case RETRO_DEVICE_ID_JOYPAD_L2:     return (pad & NES_BTN_L2) ? 1 : 0;
        case RETRO_DEVICE_ID_JOYPAD_R2:     return (pad & NES_BTN_R2) ? 1 : 0;
        default:                            return 0;
    }
}

template <typename Fn>
bool resolve_sym(void *handle, const char *name, Fn &out) {
    out = reinterpret_cast<Fn>(dlsym(handle, name));
    return out != nullptr;
}

LibretroCore *open_or_get_core(const std::string &path) {
    auto it = g_loadedCores.find(path);
    if (it != g_loadedCores.end()) {
        return it->second;
    }
    void *handle = dlopen(path.c_str(), RTLD_LOCAL | RTLD_NOW);
    if (!handle) {
        auto slash = path.find_last_of('/');
        if (slash != std::string::npos && slash + 1 < path.size()) {
            handle = dlopen(path.substr(slash + 1).c_str(), RTLD_LOCAL | RTLD_NOW);
        }
    }
    if (!handle) {
        std::fprintf(stderr, "[RetroCoreRouter] dlopen failed for %s: %s\n", path.c_str(), dlerror());
        return nullptr;
    }
    auto *core = new LibretroCore();
    core->path = path;
    core->handle = handle;

    bool ok =
        resolve_sym(handle, "retro_init", core->retro_init) &&
        resolve_sym(handle, "retro_deinit", core->retro_deinit) &&
        resolve_sym(handle, "retro_set_environment", core->retro_set_environment) &&
        resolve_sym(handle, "retro_set_video_refresh", core->retro_set_video_refresh) &&
        resolve_sym(handle, "retro_set_audio_sample", core->retro_set_audio_sample) &&
        resolve_sym(handle, "retro_set_audio_sample_batch", core->retro_set_audio_sample_batch) &&
        resolve_sym(handle, "retro_set_input_poll", core->retro_set_input_poll) &&
        resolve_sym(handle, "retro_set_input_state", core->retro_set_input_state) &&
        resolve_sym(handle, "retro_get_system_info", core->retro_get_system_info) &&
        resolve_sym(handle, "retro_get_system_av_info", core->retro_get_system_av_info) &&
        resolve_sym(handle, "retro_set_controller_port_device", core->retro_set_controller_port_device) &&
        resolve_sym(handle, "retro_reset", core->retro_reset) &&
        resolve_sym(handle, "retro_run", core->retro_run) &&
        resolve_sym(handle, "retro_serialize_size", core->retro_serialize_size) &&
        resolve_sym(handle, "retro_serialize", core->retro_serialize) &&
        resolve_sym(handle, "retro_unserialize", core->retro_unserialize) &&
        resolve_sym(handle, "retro_load_game", core->retro_load_game) &&
        resolve_sym(handle, "retro_unload_game", core->retro_unload_game) &&
        resolve_sym(handle, "retro_get_memory_data", core->retro_get_memory_data) &&
        resolve_sym(handle, "retro_get_memory_size", core->retro_get_memory_size);

    if (!ok) {
        std::fprintf(stderr, "[RetroCoreRouter] Missing required libretro symbol in %s\n", path.c_str());
        dlclose(handle);
        delete core;
        return nullptr;
    }

    struct retro_system_info sysInfo{};
    core->retro_get_system_info(&sysInfo);
    core->name = sysInfo.library_name ? sysInfo.library_name : "Unknown";

    g_loadedCores[path] = core;
    return core;
}

bool activate_core_for_system_locked(NesSystemType system) {
    auto it = g_systemCorePaths.find(system);
    if (it == g_systemCorePaths.end() || it->second.empty()) {
        std::fprintf(stderr, "[RetroCoreRouter] No core registered for system %d\n", static_cast<int>(system));
        return false;
    }
    LibretroCore *target = open_or_get_core(it->second);
    if (!target) return false;

    if (g_activeCore != target) {
        if (g_activeCore) {
            if (g_loaded) {
                g_activeCore->retro_unload_game();
                g_loaded = false;
            }
            if (g_activeCore->initialized) {
                g_activeCore->retro_deinit();
                g_activeCore->initialized = false;
            }
        }
        g_activeCore = target;
    }

    if (!g_activeCore->initialized) {
        g_pixelFormat = RETRO_PIXEL_FORMAT_0RGB1555;
        g_rotation = 0;
        g_activeCore->retro_set_environment(on_environment);
        g_activeCore->retro_set_video_refresh(on_video_refresh);
        g_activeCore->retro_set_audio_sample(on_audio_sample);
        g_activeCore->retro_set_audio_sample_batch(on_audio_sample_batch);
        g_activeCore->retro_set_input_poll(on_input_poll);
        g_activeCore->retro_set_input_state(on_input_state);
        g_activeCore->retro_init();
        g_activeCore->initialized = true;
    }
    g_activeSystem = system;
    return true;
}

} // namespace

extern "C" {

bool nes_core_register_core_path(NesSystemType system, const char *dylib_path) {
    if (!dylib_path || !*dylib_path) return false;
    std::lock_guard<std::mutex> lock(g_coreMutex);
    g_systemCorePaths[system] = dylib_path;
    return true;
}

NesSystemType nes_core_detect_system(const char *rom_path, const uint8_t *rom_data, size_t rom_size) {
    std::string ext = lowercase_ext(rom_path);
    if (ext == "nes" || ext == "unf" || ext == "unif" || ext == "fds") return NES_SYSTEM_NES;
    if (ext == "gba") return NES_SYSTEM_GBA;
    if (ext == "gbc") return NES_SYSTEM_GBC;
    if (ext == "gb" || ext == "sgb") return NES_SYSTEM_GB;
    if (ext == "sfc" || ext == "smc" || ext == "fig" || ext == "swc") return NES_SYSTEM_SNES;
    if (ext == "md" || ext == "gen" || ext == "smd" || ext == "sms" || ext == "gg" || ext == "sg") return NES_SYSTEM_MD;
    if (ext == "zip" || ext == "7z") return NES_SYSTEM_ARCADE;

    // Header magic detection fallback (e.g. .bin files)
    if (rom_data && rom_size >= 4) {
        if (rom_data[0] == 'N' && rom_data[1] == 'E' && rom_data[2] == 'S' && rom_data[3] == 0x1A) {
            return NES_SYSTEM_NES;
        }
        if (rom_size >= 0x110 && std::memcmp(rom_data + 0x100, "SEGA", 4) == 0) {
            return NES_SYSTEM_MD;
        }
        // GBA fixed Nintendo logo byte check at 0xB2 == 0x96
        if (rom_size >= 0xC0 && rom_data[0xB2] == 0x96 && rom_data[0x04] == 0x24 && rom_data[0x05] == 0xFF) {
            return NES_SYSTEM_GBA;
        }
        // GB/GBC Nintendo logo at 0x104: CE ED 66 66
        if (rom_size >= 0x150 && rom_data[0x104] == 0xCE && rom_data[0x105] == 0xED && rom_data[0x106] == 0x66) {
            return (rom_data[0x143] & 0x80) ? NES_SYSTEM_GBC : NES_SYSTEM_GB;
        }
        if (rom_data[0] == 'P' && rom_data[1] == 'K' && rom_data[2] == 0x03 && rom_data[3] == 0x04) {
            return NES_SYSTEM_ARCADE;
        }
    }
    if (ext == "bin") return NES_SYSTEM_MD;
    return NES_SYSTEM_NES;
}

bool nes_core_init(const char *system_dir) {
    std::lock_guard<std::mutex> lock(g_coreMutex);
    if (system_dir) {
        g_systemDir = system_dir;
    }
    return true;
}

bool nes_core_load_rom_for_system(NesSystemType system, const uint8_t *rom_data, size_t rom_size, const char *rom_path) {
    std::lock_guard<std::mutex> lock(g_coreMutex);

    if (!activate_core_for_system_locked(system)) {
        return false;
    }

    if (g_loaded) {
        g_activeCore->retro_unload_game();
        g_loaded = false;
    }

    g_touchPad.store(0, std::memory_order_relaxed);
    g_touchLatch.store(0, std::memory_order_relaxed);
    g_hwPad.store(0, std::memory_order_relaxed);
    g_frameCounter.store(0, std::memory_order_relaxed);
    g_audioRead.store(0, std::memory_order_relaxed);
    g_audioWrite.store(0, std::memory_order_relaxed);
    g_pixelFormat = RETRO_PIXEL_FORMAT_0RGB1555;
    g_rotation = 0;
    g_aspectRatio = default_aspect_for_system(system);
    g_fps = 60.0;
    g_coreSampleRate = 48000.0;
    g_resamplePhase = 0.0;
    g_lastSrcL = 0;
    g_lastSrcR = 0;
    {
        std::lock_guard<std::mutex> flock(g_frameMutex);
        g_hasFrame = false;
        std::memset(g_frameRgba, 0, sizeof(g_frameRgba));
    }

    struct retro_system_info sysInfo{};
    g_activeCore->retro_get_system_info(&sysInfo);

    struct retro_game_info info{};
    info.path = rom_path ? rom_path : "rom.bin";
    info.meta = nullptr;
    if (sysInfo.need_fullpath && file_exists_on_disk(rom_path)) {
        info.data = nullptr;
        info.size = 0;
    } else {
        if (!rom_data || rom_size < 16) {
            return false;
        }
        info.data = rom_data;
        info.size = rom_size;
    }

    bool ok = g_activeCore->retro_load_game(&info);
    if (ok) {
        g_activeCore->retro_set_controller_port_device(0, RETRO_DEVICE_JOYPAD);
        g_activeCore->retro_set_controller_port_device(1, RETRO_DEVICE_JOYPAD);
        struct retro_system_av_info av{};
        g_activeCore->retro_get_system_av_info(&av);
        if (av.timing.sample_rate > 8000.0) {
            g_coreSampleRate = av.timing.sample_rate;
        }
        if (av.timing.fps > 10.0) {
            g_fps = av.timing.fps;
        }
        if (av.geometry.aspect_ratio > 0.1f) {
            g_aspectRatio = av.geometry.aspect_ratio;
        } else if (av.geometry.base_width > 0 && av.geometry.base_height > 0) {
            g_aspectRatio = static_cast<float>(av.geometry.base_width) / static_cast<float>(av.geometry.base_height);
        }
        if ((g_rotation == 1 || g_rotation == 3) && g_aspectRatio > 1.0f) {
            g_aspectRatio = 1.0f / g_aspectRatio;
        }
        g_loaded = true;
    }
    return ok;
}

bool nes_core_load_rom(const uint8_t *rom_data, size_t rom_size, const char *rom_path) {
    NesSystemType sys = nes_core_detect_system(rom_path, rom_data, rom_size);
    return nes_core_load_rom_for_system(sys, rom_data, rom_size, rom_path);
}

void nes_core_unload_rom(void) {
    std::lock_guard<std::mutex> lock(g_coreMutex);
    if (g_activeCore && g_loaded) {
        g_activeCore->retro_unload_game();
        g_loaded = false;
    }
    g_touchPad.store(0, std::memory_order_relaxed);
    g_touchLatch.store(0, std::memory_order_relaxed);
    g_hwPad.store(0, std::memory_order_relaxed);
    g_audioRead.store(0, std::memory_order_relaxed);
    g_audioWrite.store(0, std::memory_order_relaxed);
}

void nes_core_reset(void) {
    std::lock_guard<std::mutex> lock(g_coreMutex);
    if (g_activeCore && g_loaded) {
        g_activeCore->retro_reset();
    }
}

bool nes_core_is_loaded(void) {
    std::lock_guard<std::mutex> lock(g_coreMutex);
    return g_loaded;
}

NesSystemType nes_core_get_system_type(void) {
    std::lock_guard<std::mutex> lock(g_coreMutex);
    return g_activeSystem;
}

float nes_core_get_aspect_ratio(void) {
    std::lock_guard<std::mutex> lock(g_coreMutex);
    return g_aspectRatio > 0.1f ? g_aspectRatio : (4.0f / 3.0f);
}

double nes_core_get_fps(void) {
    std::lock_guard<std::mutex> lock(g_coreMutex);
    return g_fps > 10.0 ? g_fps : 60.0;
}

const char *nes_core_get_core_name(void) {
    std::lock_guard<std::mutex> lock(g_coreMutex);
    return g_activeCore ? g_activeCore->name.c_str() : "";
}

void nes_core_set_touch_pad(uint16_t mask) {
    uint16_t prev = g_touchPad.exchange(mask, std::memory_order_relaxed);
    uint16_t newlyPressed = static_cast<uint16_t>(mask & ~prev);
    if (newlyPressed) {
        g_touchLatch.fetch_or(newlyPressed, std::memory_order_relaxed);
    }
}

void nes_core_set_hardware_pad(uint16_t mask) {
    g_hwPad.store(mask, std::memory_order_relaxed);
}

uint16_t nes_core_get_effective_pad(void) {
    return compute_effective_pad();
}

void nes_core_step_frame(void) {
    std::lock_guard<std::mutex> lock(g_coreMutex);
    if (!g_activeCore || !g_loaded) return;
    g_frameCounter.fetch_add(1, std::memory_order_relaxed);
    g_activeCore->retro_run();
    // Latch has now been observed by at least one full emulated frame; clear it.
    g_touchLatch.store(0, std::memory_order_relaxed);
}

bool nes_core_copy_frame_rgba(uint8_t *dst_rgba, int *out_width, int *out_height) {
    if (!dst_rgba) return false;
    std::lock_guard<std::mutex> lock(g_frameMutex);
    if (!g_hasFrame) return false;
    size_t byteCount = static_cast<size_t>(g_frameWidth) * static_cast<size_t>(g_frameHeight) * 4u;
    std::memcpy(dst_rgba, g_frameRgba, byteCount);
    if (out_width) *out_width = g_frameWidth;
    if (out_height) *out_height = g_frameHeight;
    return true;
}

size_t nes_core_read_audio_frames(int16_t *dst_stereo, size_t max_frames) {
    if (!dst_stereo || max_frames == 0) return 0;
    size_t r = g_audioRead.load(std::memory_order_relaxed);
    size_t w = g_audioWrite.load(std::memory_order_acquire);
    size_t avail = w - r;
    size_t count = avail < max_frames ? avail : max_frames;
    for (size_t i = 0; i < count; ++i) {
        size_t idx = ((r + i) & kAudioRingMask) * 2;
        dst_stereo[i * 2] = g_audioRing[idx];
        dst_stereo[i * 2 + 1] = g_audioRing[idx + 1];
    }
    g_audioRead.store(r + count, std::memory_order_release);
    if (count < max_frames) {
        std::memset(dst_stereo + count * 2, 0, (max_frames - count) * 2 * sizeof(int16_t));
    }
    return count;
}

void nes_core_clear_audio(void) {
    size_t w = g_audioWrite.load(std::memory_order_acquire);
    g_audioRead.store(w, std::memory_order_release);
}

int nes_core_get_sample_rate(void) {
    return kOutputSampleRate;
}

bool nes_core_save_state_to_file(const char *file_path) {
    if (!file_path) return false;
    std::lock_guard<std::mutex> lock(g_coreMutex);
    if (!g_activeCore || !g_loaded) return false;
    size_t sz = g_activeCore->retro_serialize_size();
    if (sz == 0) return false;
    std::vector<uint8_t> buf(sz);
    if (!g_activeCore->retro_serialize(buf.data(), buf.size())) return false;

    std::string tmpPath = std::string(file_path) + ".tmp";
    FILE *fp = std::fopen(tmpPath.c_str(), "wb");
    if (!fp) return false;
    bool wrote = std::fwrite(buf.data(), 1, buf.size(), fp) == buf.size();
    std::fclose(fp);
    if (!wrote) {
        std::remove(tmpPath.c_str());
        return false;
    }
    std::rename(tmpPath.c_str(), file_path);
    return true;
}

bool nes_core_load_state_from_file(const char *file_path) {
    if (!file_path) return false;
    std::lock_guard<std::mutex> lock(g_coreMutex);
    if (!g_activeCore || !g_loaded) return false;
    FILE *fp = std::fopen(file_path, "rb");
    if (!fp) return false;
    std::fseek(fp, 0, SEEK_END);
    long len = std::ftell(fp);
    std::fseek(fp, 0, SEEK_SET);
    if (len <= 0 || len > 32 * 1024 * 1024) {
        std::fclose(fp);
        return false;
    }
    std::vector<uint8_t> buf(static_cast<size_t>(len));
    bool readOk = std::fread(buf.data(), 1, buf.size(), fp) == buf.size();
    std::fclose(fp);
    if (!readOk) return false;
    return g_activeCore->retro_unserialize(buf.data(), buf.size());
}

bool nes_core_save_sram_to_file(const char *file_path) {
    if (!file_path) return false;
    std::lock_guard<std::mutex> lock(g_coreMutex);
    if (!g_activeCore || !g_loaded) return false;
    size_t sz = g_activeCore->retro_get_memory_size(RETRO_MEMORY_SAVE_RAM);
    void *ptr = g_activeCore->retro_get_memory_data(RETRO_MEMORY_SAVE_RAM);
    if (!ptr || sz == 0) return true;
    FILE *fp = std::fopen(file_path, "wb");
    if (!fp) return false;
    bool ok = std::fwrite(ptr, 1, sz, fp) == sz;
    std::fclose(fp);
    return ok;
}

bool nes_core_load_sram_from_file(const char *file_path) {
    if (!file_path) return false;
    std::lock_guard<std::mutex> lock(g_coreMutex);
    if (!g_activeCore || !g_loaded) return false;
    size_t sz = g_activeCore->retro_get_memory_size(RETRO_MEMORY_SAVE_RAM);
    void *ptr = g_activeCore->retro_get_memory_data(RETRO_MEMORY_SAVE_RAM);
    if (!ptr || sz == 0) return false;
    FILE *fp = std::fopen(file_path, "rb");
    if (!fp) return false;
    size_t n = std::fread(ptr, 1, sz, fp);
    std::fclose(fp);
    return n > 0;
}

} // extern "C"
