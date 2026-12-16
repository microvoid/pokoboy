#pragma once

#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

// Supported retro console systems (each maps to an isolated open-source libretro core)
typedef enum {
  NES_SYSTEM_NES    = 0,  // FCEUmm           (.nes)
  NES_SYSTEM_GBA    = 1,  // mGBA             (.gba)
  NES_SYSTEM_GBC    = 2,  // mGBA             (.gbc)
  NES_SYSTEM_GB     = 3,  // mGBA             (.gb)
  NES_SYSTEM_SNES   = 4,  // Snes9x 2010      (.sfc, .smc)
  NES_SYSTEM_MD     = 5,  // Genesis Plus GX  (.md, .gen, .bin, .smd, .sms, .gg)
  NES_SYSTEM_ARCADE = 6   // FinalBurn Neo    (.zip)
} NesSystemType;

// Full 16-bit controller bitmask (written lock-free from native touch / hardware gamepad)
#define NES_BTN_B        (1u << 0)
#define NES_BTN_Y        (1u << 1)
#define NES_BTN_SELECT   (1u << 2)   // Also Arcade COIN
#define NES_BTN_START    (1u << 3)
#define NES_BTN_UP       (1u << 4)
#define NES_BTN_DOWN     (1u << 5)
#define NES_BTN_LEFT     (1u << 6)
#define NES_BTN_RIGHT    (1u << 7)
#define NES_BTN_A        (1u << 8)
#define NES_BTN_TURBO_B  (1u << 9)
#define NES_BTN_TURBO_A  (1u << 10)
#define NES_BTN_X        (1u << 11)
#define NES_BTN_L        (1u << 12)
#define NES_BTN_R        (1u << 13)
#define NES_BTN_L2       (1u << 14)
#define NES_BTN_R2       (1u << 15)

// Covers NES (256x240), GBA (240x160), GBC (160x144), SNES (up to 512x448),
// MD (320x240), and Arcade (up to 640x480 / vertical 224x384).
#define NES_MAX_WIDTH    640
#define NES_MAX_HEIGHT   480

// Core registration (maps a system to its isolated dynamic library / framework binary)
bool nes_core_register_core_path(NesSystemType system, const char *dylib_path);

// Auto-detect system from file path extension and optional ROM header bytes
NesSystemType nes_core_detect_system(const char *rom_path, const uint8_t *rom_data, size_t rom_size);

// Lifecycle
bool nes_core_init(const char *system_dir);
bool nes_core_load_rom(const uint8_t *rom_data, size_t rom_size, const char *rom_path);
bool nes_core_load_rom_for_system(NesSystemType system, const uint8_t *rom_data, size_t rom_size, const char *rom_path);
void nes_core_unload_rom(void);
void nes_core_reset(void);
bool nes_core_is_loaded(void);

// Active system / core metadata
NesSystemType nes_core_get_system_type(void);
float nes_core_get_aspect_ratio(void);
double nes_core_get_fps(void);
const char *nes_core_get_core_name(void);

// Zero-lock, zero-JS-bridge controller input (called directly from UIKit/Android View & hardware gamepads)
void nes_core_set_touch_pad(uint16_t mask);
void nes_core_set_hardware_pad(uint16_t mask);
uint16_t nes_core_get_effective_pad(void);

// Step exactly 1 frame
void nes_core_step_frame(void);

// Copy latest framebuffer as tightly packed RGBA8888 (width * height * 4 bytes)
bool nes_core_copy_frame_rgba(uint8_t *dst_rgba, int *out_width, int *out_height);

// Audio ring buffer pull (stereo interleaved int16_t frames; returns frames written)
size_t nes_core_read_audio_frames(int16_t *dst_stereo, size_t max_frames);
void nes_core_clear_audio(void);
int nes_core_get_sample_rate(void);

// Save states (binary blob to file path)
bool nes_core_save_state_to_file(const char *file_path);
bool nes_core_load_state_from_file(const char *file_path);

// Battery SRAM persistence (.sav)
bool nes_core_save_sram_to_file(const char *file_path);
bool nes_core_load_sram_from_file(const char *file_path);

#ifdef __cplusplus
}
#endif
