#import "NesEngineBridge.h"
#include "NesCoreWrapper.h"

static NesSystemType systemEnumFromString(NSString *sys) {
  NSString *s = [sys lowercaseString];
  if ([s isEqualToString:@"gba"]) return NES_SYSTEM_GBA;
  if ([s isEqualToString:@"gbc"]) return NES_SYSTEM_GBC;
  if ([s isEqualToString:@"gb"]) return NES_SYSTEM_GB;
  if ([s isEqualToString:@"snes"] || [s isEqualToString:@"sfc"]) return NES_SYSTEM_SNES;
  if ([s isEqualToString:@"md"] || [s isEqualToString:@"genesis"] || [s isEqualToString:@"sms"] || [s isEqualToString:@"gg"]) return NES_SYSTEM_MD;
  if ([s isEqualToString:@"arcade"] || [s isEqualToString:@"fbneo"] || [s isEqualToString:@"neogeo"]) return NES_SYSTEM_ARCADE;
  return NES_SYSTEM_NES;
}

static NSString *stringFromSystemEnum(NesSystemType sys) {
  switch (sys) {
    case NES_SYSTEM_GBA: return @"gba";
    case NES_SYSTEM_GBC: return @"gbc";
    case NES_SYSTEM_GB: return @"gb";
    case NES_SYSTEM_SNES: return @"snes";
    case NES_SYSTEM_MD: return @"md";
    case NES_SYSTEM_ARCADE: return @"arcade";
    case NES_SYSTEM_NES:
    default: return @"nes";
  }
}

static void registerEmbeddedFrameworksOnce(void) {
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    NSString *fwRoot = [[NSBundle mainBundle] privateFrameworksPath];
    if (!fwRoot) {
      fwRoot = [[[NSBundle mainBundle] bundlePath] stringByAppendingPathComponent:@"Frameworks"];
    }
    NSString *fceumm = [fwRoot stringByAppendingPathComponent:@"CoreFCEUmm.framework/CoreFCEUmm"];
    NSString *mgba = [fwRoot stringByAppendingPathComponent:@"CoreMGBA.framework/CoreMGBA"];
    NSString *snes9x = [fwRoot stringByAppendingPathComponent:@"CoreSnes9x.framework/CoreSnes9x"];
    NSString *genplus = [fwRoot stringByAppendingPathComponent:@"CoreGenPlus.framework/CoreGenPlus"];
    NSString *fbneo = [fwRoot stringByAppendingPathComponent:@"CoreFBNeo.framework/CoreFBNeo"];

    nes_core_register_core_path(NES_SYSTEM_NES, [fceumm fileSystemRepresentation]);
    nes_core_register_core_path(NES_SYSTEM_GBA, [mgba fileSystemRepresentation]);
    nes_core_register_core_path(NES_SYSTEM_GBC, [mgba fileSystemRepresentation]);
    nes_core_register_core_path(NES_SYSTEM_GB, [mgba fileSystemRepresentation]);
    nes_core_register_core_path(NES_SYSTEM_SNES, [snes9x fileSystemRepresentation]);
    nes_core_register_core_path(NES_SYSTEM_MD, [genplus fileSystemRepresentation]);
    nes_core_register_core_path(NES_SYSTEM_ARCADE, [fbneo fileSystemRepresentation]);
  });
}

@implementation NesCoreBridge

+ (BOOL)initializeWithSystemDir:(NSString *)systemDir {
  registerEmbeddedFrameworksOnce();
  return nes_core_init([systemDir fileSystemRepresentation]) ? YES : NO;
}

+ (BOOL)loadRomAtPath:(NSString *)romPath {
  registerEmbeddedFrameworksOnce();
  NSData *data = [NSData dataWithContentsOfFile:romPath];
  if (!data || data.length < 16) {
    return NO;
  }
  return nes_core_load_rom((const uint8_t *)data.bytes, (size_t)data.length, [romPath fileSystemRepresentation]) ? YES : NO;
}

+ (BOOL)loadRomAtPath:(NSString *)romPath system:(NSString *)system {
  registerEmbeddedFrameworksOnce();
  NSData *data = [NSData dataWithContentsOfFile:romPath];
  if (!data || data.length < 16) {
    return NO;
  }
  if (!system || system.length == 0 || [system isEqualToString:@"auto"]) {
    return nes_core_load_rom((const uint8_t *)data.bytes, (size_t)data.length, [romPath fileSystemRepresentation]) ? YES : NO;
  }
  NesSystemType sys = systemEnumFromString(system);
  return nes_core_load_rom_for_system(sys, (const uint8_t *)data.bytes, (size_t)data.length, [romPath fileSystemRepresentation]) ? YES : NO;
}

+ (void)unloadRom {
  nes_core_unload_rom();
}

+ (void)reset {
  nes_core_reset();
}

+ (BOOL)isLoaded {
  return nes_core_is_loaded() ? YES : NO;
}

+ (NSString *)activeSystem {
  return stringFromSystemEnum(nes_core_get_system_type());
}

+ (NSString *)activeCoreName {
  const char *n = nes_core_get_core_name();
  return n ? [NSString stringWithUTF8String:n] : @"";
}

+ (float)aspectRatio {
  return nes_core_get_aspect_ratio();
}

+ (double)targetFps {
  return nes_core_get_fps();
}

+ (void)setTouchPadMask:(uint16_t)mask {
  nes_core_set_touch_pad(mask);
}

+ (void)setHardwarePadMask:(uint16_t)mask {
  nes_core_set_hardware_pad(mask);
}

+ (uint16_t)effectivePadMask {
  return nes_core_get_effective_pad();
}

+ (void)stepFrame {
  nes_core_step_frame();
}

+ (BOOL)copyFrameRgbaToBuffer:(void *)dstBuffer width:(int *)outWidth height:(int *)outHeight {
  return nes_core_copy_frame_rgba((uint8_t *)dstBuffer, outWidth, outHeight) ? YES : NO;
}

+ (NSUInteger)readAudioFramesToBuffer:(int16_t *)dstStereo maxFrames:(NSUInteger)maxFrames {
  return (NSUInteger)nes_core_read_audio_frames(dstStereo, (size_t)maxFrames);
}

+ (void)clearAudio {
  nes_core_clear_audio();
}

+ (int)sampleRate {
  return nes_core_get_sample_rate();
}

+ (BOOL)saveStateToPath:(NSString *)filePath {
  return nes_core_save_state_to_file([filePath fileSystemRepresentation]) ? YES : NO;
}

+ (BOOL)loadStateFromPath:(NSString *)filePath {
  return nes_core_load_state_from_file([filePath fileSystemRepresentation]) ? YES : NO;
}

+ (BOOL)saveSramToPath:(NSString *)filePath {
  return nes_core_save_sram_to_file([filePath fileSystemRepresentation]) ? YES : NO;
}

+ (BOOL)loadSramFromPath:(NSString *)filePath {
  return nes_core_load_sram_from_file([filePath fileSystemRepresentation]) ? YES : NO;
}

@end
