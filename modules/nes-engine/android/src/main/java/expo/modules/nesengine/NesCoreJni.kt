package expo.modules.nesengine

object NesCoreJni {
  init {
    System.loadLibrary("nesengine")
  }

  const val MAX_WIDTH = 640
  const val MAX_HEIGHT = 480

  const val BTN_B = 1 shl 0
  const val BTN_Y = 1 shl 1
  const val BTN_SELECT = 1 shl 2
  const val BTN_START = 1 shl 3
  const val BTN_UP = 1 shl 4
  const val BTN_DOWN = 1 shl 5
  const val BTN_LEFT = 1 shl 6
  const val BTN_RIGHT = 1 shl 7
  const val BTN_A = 1 shl 8
  const val BTN_TURBO_B = 1 shl 9
  const val BTN_TURBO_A = 1 shl 10
  const val BTN_X = 1 shl 11
  const val BTN_L = 1 shl 12
  const val BTN_R = 1 shl 13
  const val BTN_L2 = 1 shl 14
  const val BTN_R2 = 1 shl 15

  external fun nativeRegisterCoreDir(nativeLibDir: String)
  external fun nativeInit(sysDir: String): Boolean
  external fun nativeLoadRom(romPath: String, system: String = "auto"): Boolean
  external fun nativeUnloadRom()
  external fun nativeReset()
  external fun nativeIsLoaded(): Boolean
  external fun nativeGetActiveSystem(): String
  external fun nativeGetAspectRatio(): Float
  external fun nativeSetTouchPad(mask: Int)
  external fun nativeSetHardwarePad(mask: Int)
  external fun nativeStepFrame()
  external fun nativeCopyFrameRgba(dst: ByteArray, outDims: IntArray): Int
  external fun nativeReadAudioFrames(dst: ShortArray, maxFrames: Int): Int
  external fun nativeClearAudio()
  external fun nativeGetSampleRate(): Int
  external fun nativeSaveState(filePath: String): Boolean
  external fun nativeLoadState(filePath: String): Boolean
}
