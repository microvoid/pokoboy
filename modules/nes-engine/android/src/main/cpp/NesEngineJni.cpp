#include <jni.h>
#include <fstream>
#include <string>
#include <vector>
#include "NesCoreWrapper.h"

namespace {
NesSystemType parseSystemString(const std::string &s) {
  if (s == "gba") return NES_SYSTEM_GBA;
  if (s == "gbc") return NES_SYSTEM_GBC;
  if (s == "gb") return NES_SYSTEM_GB;
  if (s == "snes" || s == "sfc") return NES_SYSTEM_SNES;
  if (s == "md" || s == "genesis" || s == "sms" || s == "gg") return NES_SYSTEM_MD;
  if (s == "arcade" || s == "fbneo" || s == "neogeo") return NES_SYSTEM_ARCADE;
  return NES_SYSTEM_NES;
}

const char *systemToString(NesSystemType sys) {
  switch (sys) {
    case NES_SYSTEM_GBA: return "gba";
    case NES_SYSTEM_GBC: return "gbc";
    case NES_SYSTEM_GB: return "gb";
    case NES_SYSTEM_SNES: return "snes";
    case NES_SYSTEM_MD: return "md";
    case NES_SYSTEM_ARCADE: return "arcade";
    case NES_SYSTEM_NES:
    default: return "nes";
  }
}
} // namespace

extern "C" {

JNIEXPORT void JNICALL
Java_expo_modules_nesengine_NesCoreJni_nativeRegisterCoreDir(JNIEnv *env, jclass, jstring nativeLibDir) {
  const char *cDir = env->GetStringUTFChars(nativeLibDir, nullptr);
  std::string dir(cDir ? cDir : "");
  env->ReleaseStringUTFChars(nativeLibDir, cDir);
  if (dir.empty()) return;
  nes_core_register_core_path(NES_SYSTEM_NES, (dir + "/libcore_fceumm.so").c_str());
  nes_core_register_core_path(NES_SYSTEM_GBA, (dir + "/libcore_mgba.so").c_str());
  nes_core_register_core_path(NES_SYSTEM_GBC, (dir + "/libcore_mgba.so").c_str());
  nes_core_register_core_path(NES_SYSTEM_GB, (dir + "/libcore_mgba.so").c_str());
  nes_core_register_core_path(NES_SYSTEM_SNES, (dir + "/libcore_snes9x.so").c_str());
  nes_core_register_core_path(NES_SYSTEM_MD, (dir + "/libcore_genplus.so").c_str());
  nes_core_register_core_path(NES_SYSTEM_ARCADE, (dir + "/libcore_fbneo.so").c_str());
}

JNIEXPORT jboolean JNICALL
Java_expo_modules_nesengine_NesCoreJni_nativeInit(JNIEnv *env, jclass, jstring sysDir) {
  const char *cDir = env->GetStringUTFChars(sysDir, nullptr);
  bool ok = nes_core_init(cDir);
  env->ReleaseStringUTFChars(sysDir, cDir);
  return ok ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jboolean JNICALL
Java_expo_modules_nesengine_NesCoreJni_nativeLoadRom(JNIEnv *env, jclass, jstring romPath, jstring system) {
  const char *cPath = env->GetStringUTFChars(romPath, nullptr);
  const char *cSys = system ? env->GetStringUTFChars(system, nullptr) : nullptr;
  std::string sysStr = cSys ? cSys : "auto";
  if (cSys) env->ReleaseStringUTFChars(system, cSys);

  std::ifstream in(cPath, std::ios::binary);
  if (!in.good()) {
    env->ReleaseStringUTFChars(romPath, cPath);
    return JNI_FALSE;
  }
  std::vector<uint8_t> data((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
  bool ok = false;
  if (sysStr.empty() || sysStr == "auto") {
    ok = nes_core_load_rom(data.data(), data.size(), cPath);
  } else {
    ok = nes_core_load_rom_for_system(parseSystemString(sysStr), data.data(), data.size(), cPath);
  }
  env->ReleaseStringUTFChars(romPath, cPath);
  return ok ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT void JNICALL
Java_expo_modules_nesengine_NesCoreJni_nativeUnloadRom(JNIEnv *, jclass) {
  nes_core_unload_rom();
}

JNIEXPORT void JNICALL
Java_expo_modules_nesengine_NesCoreJni_nativeReset(JNIEnv *, jclass) {
  nes_core_reset();
}

JNIEXPORT jboolean JNICALL
Java_expo_modules_nesengine_NesCoreJni_nativeIsLoaded(JNIEnv *, jclass) {
  return nes_core_is_loaded() ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jstring JNICALL
Java_expo_modules_nesengine_NesCoreJni_nativeGetActiveSystem(JNIEnv *env, jclass) {
  return env->NewStringUTF(systemToString(nes_core_get_system_type()));
}

JNIEXPORT jfloat JNICALL
Java_expo_modules_nesengine_NesCoreJni_nativeGetAspectRatio(JNIEnv *, jclass) {
  return nes_core_get_aspect_ratio();
}

JNIEXPORT void JNICALL
Java_expo_modules_nesengine_NesCoreJni_nativeSetTouchPad(JNIEnv *, jclass, jint mask) {
  nes_core_set_touch_pad(static_cast<uint16_t>(mask & 0xFFFF));
}

JNIEXPORT void JNICALL
Java_expo_modules_nesengine_NesCoreJni_nativeSetHardwarePad(JNIEnv *, jclass, jint mask) {
  nes_core_set_hardware_pad(static_cast<uint16_t>(mask & 0xFFFF));
}

JNIEXPORT void JNICALL
Java_expo_modules_nesengine_NesCoreJni_nativeStepFrame(JNIEnv *, jclass) {
  nes_core_step_frame();
}

JNIEXPORT jint JNICALL
Java_expo_modules_nesengine_NesCoreJni_nativeCopyFrameRgba(JNIEnv *env, jclass, jbyteArray dst, jintArray outDims) {
  jbyte *ptr = env->GetByteArrayElements(dst, nullptr);
  if (!ptr) return 0;
  int w = 0, h = 0;
  bool ok = nes_core_copy_frame_rgba(reinterpret_cast<uint8_t *>(ptr), &w, &h);
  env->ReleaseByteArrayElements(dst, ptr, 0);
  if (ok && outDims) {
    jint dims[2] = {w, h};
    env->SetIntArrayRegion(outDims, 0, 2, dims);
  }
  return ok ? 1 : 0;
}

JNIEXPORT jint JNICALL
Java_expo_modules_nesengine_NesCoreJni_nativeReadAudioFrames(JNIEnv *env, jclass, jshortArray dst, jint maxFrames) {
  jshort *ptr = env->GetShortArrayElements(dst, nullptr);
  if (!ptr) return 0;
  size_t n = nes_core_read_audio_frames(reinterpret_cast<int16_t *>(ptr), static_cast<size_t>(maxFrames));
  env->ReleaseShortArrayElements(dst, ptr, 0);
  return static_cast<jint>(n);
}

JNIEXPORT void JNICALL
Java_expo_modules_nesengine_NesCoreJni_nativeClearAudio(JNIEnv *, jclass) {
  nes_core_clear_audio();
}

JNIEXPORT jint JNICALL
Java_expo_modules_nesengine_NesCoreJni_nativeGetSampleRate(JNIEnv *, jclass) {
  return nes_core_get_sample_rate();
}

JNIEXPORT jboolean JNICALL
Java_expo_modules_nesengine_NesCoreJni_nativeSaveState(JNIEnv *env, jclass, jstring filePath) {
  const char *cPath = env->GetStringUTFChars(filePath, nullptr);
  bool ok = nes_core_save_state_to_file(cPath);
  env->ReleaseStringUTFChars(filePath, cPath);
  return ok ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jboolean JNICALL
Java_expo_modules_nesengine_NesCoreJni_nativeLoadState(JNIEnv *env, jclass, jstring filePath) {
  const char *cPath = env->GetStringUTFChars(filePath, nullptr);
  bool ok = nes_core_load_state_from_file(cPath);
  env->ReleaseStringUTFChars(filePath, cPath);
  return ok ? JNI_TRUE : JNI_FALSE;
}

} // extern "C"
