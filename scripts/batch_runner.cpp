// Native Multi-System ROM Execution Verifier
// Compiles directly against modules/nes-engine/cpp/NesCoreWrapper.cpp (the exact production core router!)
// Usage:
//   batch_runner --cores-dir <dir> --system <nes|gba|gbc|gb|snes|md|arcade> --rom <path> [--frames 120] [--ppm <out.ppm>]

#include "NesCoreWrapper.h"

#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <set>
#include <string>
#include <vector>

static NesSystemType parse_system(const std::string &s) {
    if (s == "nes") return NES_SYSTEM_NES;
    if (s == "gba") return NES_SYSTEM_GBA;
    if (s == "gbc") return NES_SYSTEM_GBC;
    if (s == "gb") return NES_SYSTEM_GB;
    if (s == "snes") return NES_SYSTEM_SNES;
    if (s == "md") return NES_SYSTEM_MD;
    if (s == "arcade") return NES_SYSTEM_ARCADE;
    return NES_SYSTEM_NES;
}

static std::string json_escape(const std::string &in) {
    std::string out;
    for (char c : in) {
        if (c == '"' || c == '\\') out.push_back('\\');
        if (static_cast<unsigned char>(c) >= 0x20) out.push_back(c);
    }
    return out;
}

int main(int argc, char **argv) {
    std::string coresDir;
    std::string systemStr = "nes";
    std::string romPath;
    std::string ppmOut;
    std::string sysDir = "/tmp/retro_pocket_sys";
    int totalFrames = 120;

    for (int i = 1; i < argc; ++i) {
        std::string a = argv[i];
        if (a == "--cores-dir" && i + 1 < argc) coresDir = argv[++i];
        else if (a == "--system" && i + 1 < argc) systemStr = argv[++i];
        else if (a == "--rom" && i + 1 < argc) romPath = argv[++i];
        else if (a == "--ppm" && i + 1 < argc) ppmOut = argv[++i];
        else if (a == "--sys-dir" && i + 1 < argc) sysDir = argv[++i];
        else if (a == "--frames" && i + 1 < argc) totalFrames = std::atoi(argv[++i]);
    }

    if (coresDir.empty() || romPath.empty()) {
        std::fprintf(stderr, "Usage: batch_runner --cores-dir <dir> --system <sys> --rom <path>\n");
        return 2;
    }

    auto t0 = std::chrono::steady_clock::now();

    nes_core_register_core_path(NES_SYSTEM_NES, (coresDir + "/CoreFCEUmm.dylib").c_str());
    nes_core_register_core_path(NES_SYSTEM_GBA, (coresDir + "/CoreMGBA.dylib").c_str());
    nes_core_register_core_path(NES_SYSTEM_GBC, (coresDir + "/CoreMGBA.dylib").c_str());
    nes_core_register_core_path(NES_SYSTEM_GB, (coresDir + "/CoreMGBA.dylib").c_str());
    nes_core_register_core_path(NES_SYSTEM_SNES, (coresDir + "/CoreSnes9x.dylib").c_str());
    nes_core_register_core_path(NES_SYSTEM_MD, (coresDir + "/CoreGenPlus.dylib").c_str());
    nes_core_register_core_path(NES_SYSTEM_ARCADE, (coresDir + "/CoreFBNeo.dylib").c_str());
    nes_core_init(sysDir.c_str());

    std::ifstream in(romPath, std::ios::binary);
    if (!in.good()) {
        std::printf("{\"ok\":false,\"error\":\"cannot_open_file\"}\n");
        return 1;
    }
    std::vector<uint8_t> romData((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
    in.close();

    NesSystemType sys = parse_system(systemStr);
    bool loaded = nes_core_load_rom_for_system(sys, romData.data(), romData.size(), romPath.c_str());
    if (!loaded) {
        std::printf("{\"ok\":false,\"system\":\"%s\",\"core\":\"%s\",\"error\":\"load_failed\"}\n",
                    json_escape(systemStr).c_str(), json_escape(nes_core_get_core_name()).c_str());
        return 1;
    }

    std::vector<uint8_t> rgba(NES_MAX_WIDTH * NES_MAX_HEIGHT * 4, 0);
    std::vector<uint8_t> bestRgba;
    int bestW = 0, bestH = 0;
    double bestScore = -1.0;
    size_t totalAudioFrames = 0;
    int16_t audioTmp[4096 * 2];

    for (int f = 0; f < totalFrames; ++f) {
        // Gentle arcade coin / START / A pulses to advance past logos/bios/attract screens
        uint16_t pad = 0;
        if (sys == NES_SYSTEM_ARCADE && f >= 30 && f < 36) pad |= NES_BTN_SELECT; // insert coin
        if (f >= 45 && f < 52) pad |= NES_BTN_START;
        if (f >= 75 && f < 82) pad |= NES_BTN_A;
        if (f >= 95 && f < 102) pad |= NES_BTN_START;
        nes_core_set_hardware_pad(pad);
        nes_core_step_frame();

        size_t got = nes_core_read_audio_frames(audioTmp, 4096);
        totalAudioFrames += got;

        // Sample candidate frames to pick the richest rendered frame for visual proof
        if (f == 25 || f == 60 || f == 90 || f == totalFrames - 1) {
            int w = 0, h = 0;
            if (nes_core_copy_frame_rgba(rgba.data(), &w, &h) && w > 0 && h > 0) {
                size_t totalPx = static_cast<size_t>(w) * static_cast<size_t>(h);
                size_t nonBlack = 0;
                std::set<uint32_t> colors;
                // Sample stride for speed
                size_t stride = totalPx > 16000 ? 4 : 1;
                for (size_t i = 0; i < totalPx; i += stride) {
                    uint8_t r = rgba[i * 4 + 0];
                    uint8_t g = rgba[i * 4 + 1];
                    uint8_t b = rgba[i * 4 + 2];
                    if (r > 8 || g > 8 || b > 8) nonBlack++;
                    if (colors.size() < 256) {
                        uint32_t key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
                        colors.insert(key);
                    }
                }
                double ratio = static_cast<double>(nonBlack) / static_cast<double>((totalPx + stride - 1) / stride);
                double score = static_cast<double>(colors.size()) + ratio * 20.0;
                if (score > bestScore) {
                    bestScore = score;
                    bestW = w;
                    bestH = h;
                    bestRgba.assign(rgba.begin(), rgba.begin() + totalPx * 4);
                }
            }
        }
    }

    // Verify save-state round-trip
    std::string statePath = "/tmp/retro_state_" + std::to_string(reinterpret_cast<uintptr_t>(&rgba)) + "_" + std::to_string(totalFrames) + ".sav";
    bool saveOk = nes_core_save_state_to_file(statePath.c_str());
    bool loadOk = saveOk ? nes_core_load_state_from_file(statePath.c_str()) : false;
    std::remove(statePath.c_str());

    // Recompute exact metrics on best frame
    double nonBlackRatio = 0.0;
    size_t uniqueColors = 0;
    if (bestW > 0 && bestH > 0 && !bestRgba.empty()) {
        size_t totalPx = static_cast<size_t>(bestW) * static_cast<size_t>(bestH);
        size_t nonBlack = 0;
        std::set<uint32_t> colors;
        for (size_t i = 0; i < totalPx; ++i) {
            uint8_t r = bestRgba[i * 4 + 0];
            uint8_t g = bestRgba[i * 4 + 1];
            uint8_t b = bestRgba[i * 4 + 2];
            if (r > 8 || g > 8 || b > 8) nonBlack++;
            if (colors.size() < 512) {
                uint32_t key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
                colors.insert(key);
            }
        }
        nonBlackRatio = static_cast<double>(nonBlack) / static_cast<double>(totalPx);
        uniqueColors = colors.size();

        if (!ppmOut.empty()) {
            FILE *fp = std::fopen(ppmOut.c_str(), "wb");
            if (fp) {
                std::fprintf(fp, "P6\n%d %d\n255\n", bestW, bestH);
                std::vector<uint8_t> rgb(totalPx * 3);
                for (size_t i = 0; i < totalPx; ++i) {
                    rgb[i * 3 + 0] = bestRgba[i * 4 + 0];
                    rgb[i * 3 + 1] = bestRgba[i * 4 + 1];
                    rgb[i * 3 + 2] = bestRgba[i * 4 + 2];
                }
                std::fwrite(rgb.data(), 1, rgb.size(), fp);
                std::fclose(fp);
            }
        }
    }

    auto t1 = std::chrono::steady_clock::now();
    long ms = std::chrono::duration_cast<std::chrono::milliseconds>(t1 - t0).count();

    bool isFbneoErrorScreen = (sys == NES_SYSTEM_ARCADE && !saveOk && bestW == 640 && bestH == 480);
    bool visualOk = !isFbneoErrorScreen && (bestW > 0 && bestH > 0 && (uniqueColors >= 2 || nonBlackRatio > 0.01));
    std::printf(
        "{\"ok\":%s,\"loaded\":true,\"visualOk\":%s,\"system\":\"%s\",\"core\":\"%s\","
        "\"width\":%d,\"height\":%d,\"aspect\":%.4f,\"fps\":%.2f,\"sampleRate\":%d,"
        "\"nonBlackRatio\":%.4f,\"uniqueColors\":%zu,\"audioFrames\":%zu,"
        "\"saveOk\":%s,\"loadOk\":%s,\"elapsedMs\":%ld%s}\n",
        visualOk ? "true" : "false",
        visualOk ? "true" : "false",
        json_escape(systemStr).c_str(),
        json_escape(nes_core_get_core_name()).c_str(),
        bestW, bestH,
        static_cast<double>(nes_core_get_aspect_ratio()),
        nes_core_get_fps(),
        nes_core_get_sample_rate(),
        nonBlackRatio,
        uniqueColors,
        totalAudioFrames,
        saveOk ? "true" : "false",
        loadOk ? "true" : "false",
        ms,
        isFbneoErrorScreen ? ",\"error\":\"fbneo_romset_error\"" : ""
    );

    nes_core_unload_rom();
    return visualOk ? 0 : 1;
}
