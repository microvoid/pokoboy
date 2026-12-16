package expo.modules.nesengine

import android.content.Context
import android.graphics.*
import android.hardware.input.InputManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Build
import android.view.Choreographer
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.WindowInsets
import android.widget.FrameLayout
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.FileOutputStream
import java.nio.ByteBuffer
import kotlin.concurrent.thread
import kotlin.math.max
import kotlin.math.min

class NesPlayerView(context: Context, appContext: AppContext) : ExpoView(context, appContext),
  Choreographer.FrameCallback, InputManager.InputDeviceListener {

  companion object {
    @Volatile
    var activeInstance: NesPlayerView? = null
  }

  val onPauseRequested by EventDispatcher()
  val onQuickSaveRequested by EventDispatcher()
  val onRotateRequested by EventDispatcher()
  val onHardwareControllerChange by EventDispatcher()
  val onLayoutEditFinished by EventDispatcher()
  val onRomStatusChange by EventDispatcher()

  private val screenView = ScreenCanvasView(context)
  private val gamepadView = NesGamepadView(context)
  private val inputManager = context.getSystemService(Context.INPUT_SERVICE) as? InputManager

  private val rgbaBytes = ByteArray(NesCoreJni.MAX_WIDTH * NesCoreJni.MAX_HEIGHT * 4)
  private val frameDims = IntArray(2)
  private var bitmap: Bitmap = Bitmap.createBitmap(256, 224, Bitmap.Config.ARGB_8888)
  private var lastW = 256
  private var lastH = 224

  private var romPath = ""
  private var requestedSystem = "auto"
  private var currentAspectRatio = 4f / 3f
  private var isPausedState = false
  private var isMutedState = false
  private var lastFrameNs = 0L
  private var accumulatorSec = 0.0
  private val targetFrameSec = 1.0 / 60.0988

  private var audioTrack: AudioTrack? = null
  @Volatile private var audioRunning = false
  private var hwPadMask = 0
  private var hwInputActivated = false

  init {
    val isDark = (context.resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES
    setBackgroundColor(if (isDark) Color.rgb(24, 26, 32) else Color.rgb(235, 232, 224))
    isFocusable = true
    isFocusableInTouchMode = true

    addView(screenView, FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    addView(gamepadView, FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))

    gamepadView.onPauseTapped = {
      setPaused(true)
      onPauseRequested(emptyMap<String, Any>())
    }
    gamepadView.onQuickSaveTapped = {
      onQuickSaveRequested(emptyMap<String, Any>())
    }
    gamepadView.onRotateTapped = {
      onRotateRequested(emptyMap<String, Any>())
    }
    gamepadView.onEditLayoutFinished = {
      onLayoutEditFinished(emptyMap<String, Any>())
    }

    inputManager?.registerInputDeviceListener(this, null)
    refreshHardwareControllers()
    activeInstance = this
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    activeInstance = this
    requestFocus()
    Choreographer.getInstance().postFrameCallback(this)
    if (!isPausedState && NesCoreJni.nativeIsLoaded()) {
      startAudio()
    }
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    Choreographer.getInstance().removeFrameCallback(this)
    stopAudio()
    inputManager?.unregisterInputDeviceListener(this)
  }

  private fun systemInsetsRect(): Rect {
    val wi = rootWindowInsets ?: return Rect(paddingLeft, paddingTop, paddingRight, paddingBottom)
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val ins = wi.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
      Rect(ins.left, ins.top, ins.right, ins.bottom)
    } else {
      @Suppress("DEPRECATION")
      Rect(wi.systemWindowInsetLeft, wi.systemWindowInsetTop, wi.systemWindowInsetRight, wi.systemWindowInsetBottom)
    }
  }

  override fun onApplyWindowInsets(insets: WindowInsets): WindowInsets {
    requestLayout()
    return super.onApplyWindowInsets(insets)
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    super.onLayout(changed, left, top, right, bottom)
    val w = (right - left).toFloat()
    val h = (bottom - top).toFloat()
    if (w <= 0f || h <= 0f) return
    val density = resources.displayMetrics.density
    val sys = systemInsetsRect()
    val isLandscape = w > h
    val aspect = min(1.78f, max(0.68f, currentAspectRatio))

    if (isLandscape) {
      val topPad = max(sys.top.toFloat(), 8f * density)
      val botPad = max(sys.bottom.toFloat(), 8f * density)
      val sidePad = max(sys.left.toFloat(), 16f * density) + max(sys.right.toFloat(), 16f * density)
      val availH = max(140f * density, h - topPad - botPad)
      val maxSH = max(120f * density, availH - 20f * density)
      val maxSW = max(160f * density, w - sidePad - 240f * density)
      var sw = min(maxSW, maxSH * aspect)
      var sh = sw / aspect
      if (sh > maxSH) { sh = maxSH; sw = sh * aspect }
      val sx = (w - sw) * 0.5f
      val sy = topPad + (availH - sh) * 0.5f
      screenView.lensRect.set(sx - 12f * density, sy - 10f * density, sx + sw + 12f * density, sy + sh + 10f * density)
      screenView.targetRect.set(sx, sy, sx + sw, sy + sh)
      screenView.showLensLip = false
      gamepadView.lensFrame = screenView.lensRect
    } else {
      val topY = max(sys.top.toFloat(), 24f * density) + 8f * density
      val lensSide = 12f * density
      val innerPad = 12f * density
      val lipH = 28f * density
      val availH = max(320f * density, h - topY - sys.bottom.toFloat())
      val maxSW = w - (lensSide + innerPad) * 2f
      val maxSH = availH * (if (gamepadView.showsShoulders) 0.35f else 0.38f)
      var sw = min(maxSW, maxSH * aspect)
      var sh = sw / aspect
      if (sh > maxSH) { sh = maxSH; sw = sh * aspect }
      val lensW = max(maxSW + innerPad * 2f, sw + innerPad * 2f)
      val lensX = (w - lensW) * 0.5f
      val sx = (w - sw) * 0.5f
      val sy = topY + innerPad
      screenView.lensRect.set(lensX, topY, lensX + lensW, sy + sh + lipH)
      screenView.targetRect.set(sx, sy, sx + sw, sy + sh)
      screenView.showLensLip = true
      gamepadView.lensFrame = screenView.lensRect
    }
    screenView.invalidate()
  }

  fun setGamepadLayout(mode: String) {
    gamepadView.layoutMode = mode.lowercase()
    requestLayout()
  }

  fun setSystemType(system: String) {
    requestedSystem = if (system.isBlank()) "auto" else system.lowercase()
    gamepadView.systemType = requestedSystem
    screenView.wordmark = wordmarkFor(requestedSystem)
    screenView.invalidate()
  }

  private fun wordmarkFor(sys: String): String = when (sys.lowercase()) {
    "gba" -> "POKOBOY · GBA"
    "gbc" -> "POKOBOY · GBC"
    "gb" -> "POKOBOY · GB"
    "snes" -> "POKOBOY · SNES"
    "md" -> "POKOBOY · MD"
    "arcade" -> "POKOBOY · ARCADE"
    else -> "POKOBOY · NES"
  }

  fun setRomPath(path: String) {
    if (path.isEmpty() || path == romPath) return
    romPath = path
    NesCoreJni.nativeRegisterCoreDir(context.applicationInfo.nativeLibraryDir)
    NesCoreJni.nativeInit(context.cacheDir.absolutePath)
    val ok = NesCoreJni.nativeLoadRom(path, requestedSystem)
    if (ok) {
      val resolved = NesCoreJni.nativeGetActiveSystem()
      gamepadView.systemType = resolved
      screenView.wordmark = wordmarkFor(resolved)
      val ratio = NesCoreJni.nativeGetAspectRatio()
      currentAspectRatio = if (ratio > 0.2f) ratio else (4f / 3f)
      requestLayout()
      NesCoreJni.nativeStepFrame()
      NesCoreJni.nativeStepFrame()
      pullFrame()
      if (!isPausedState) startAudio()
      onRomStatusChange(mapOf("loaded" to true, "path" to path, "system" to resolved))
    } else {
      onRomStatusChange(mapOf("loaded" to false, "path" to path, "error" to "Failed to load ROM"))
    }
  }

  fun setPaused(paused: Boolean) {
    isPausedState = paused
    if (paused) {
      gamepadView.resetAllTouches()
      stopAudio()
      NesCoreJni.nativeClearAudio()
    } else if (isAttachedToWindow && NesCoreJni.nativeIsLoaded()) {
      lastFrameNs = 0L
      accumulatorSec = 0.0
      startAudio()
    }
  }

  fun setMuted(muted: Boolean) {
    isMutedState = muted
    audioTrack?.setVolume(if (muted) 0f else 1f)
  }

  fun setHapticStrength(mode: String) { gamepadView.hapticStrength = mode }
  fun setShowTurbo(show: Boolean) { gamepadView.showTurboButtons = show }
  fun setEditLayoutMode(editing: Boolean) { gamepadView.isEditLayoutMode = editing }
  fun setLocale(code: String) { gamepadView.localeCode = code }

  fun resetGame() {
    NesCoreJni.nativeReset()
    NesCoreJni.nativeClearAudio()
    NesCoreJni.nativeStepFrame()
    pullFrame()
  }

  fun saveState(filePath: String): Boolean = NesCoreJni.nativeSaveState(filePath)

  fun loadState(filePath: String): Boolean {
    val ok = NesCoreJni.nativeLoadState(filePath)
    if (ok) {
      NesCoreJni.nativeClearAudio()
      NesCoreJni.nativeStepFrame()
      pullFrame()
    }
    return ok
  }

  fun captureThumbnail(filePath: String): Boolean {
    return try {
      FileOutputStream(filePath).use { out ->
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
      }
      true
    } catch (_: Throwable) {
      false
    }
  }

  override fun doFrame(frameTimeNanos: Long) {
    if (!isAttachedToWindow) return
    Choreographer.getInstance().postFrameCallback(this)
    if (isPausedState || gamepadView.isEditLayoutMode || !NesCoreJni.nativeIsLoaded()) {
      lastFrameNs = frameTimeNanos
      return
    }
    if (lastFrameNs == 0L) {
      lastFrameNs = frameTimeNanos
      NesCoreJni.nativeStepFrame()
      pullFrame()
      return
    }
    var dt = (frameTimeNanos - lastFrameNs) / 1_000_000_000.0
    lastFrameNs = frameTimeNanos
    if (dt > 0.05) dt = targetFrameSec
    accumulatorSec += dt
    var stepped = false
    var guard = 2
    while (accumulatorSec >= targetFrameSec * 0.9 && guard > 0) {
      NesCoreJni.nativeStepFrame()
      accumulatorSec -= targetFrameSec
      stepped = true
      guard--
    }
    if (accumulatorSec < 0.0) accumulatorSec = 0.0
    if (stepped) pullFrame()
  }

  private fun pullFrame() {
    if (NesCoreJni.nativeCopyFrameRgba(rgbaBytes, frameDims) != 1) return
    val w = frameDims[0]
    val h = frameDims[1]
    if (w <= 0 || h <= 0) return
    if (w != lastW || h != lastH) {
      lastW = w
      lastH = h
      bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    }
    bitmap.copyPixelsFromBuffer(ByteBuffer.wrap(rgbaBytes, 0, w * h * 4))
    screenView.currentBitmap = bitmap
    screenView.invalidate()
  }

  private fun startAudio() {
    if (audioRunning) return
    val rate = max(22050, NesCoreJni.nativeGetSampleRate())
    val minBuf = AudioTrack.getMinBufferSize(
      rate, AudioFormat.CHANNEL_OUT_STEREO, AudioFormat.ENCODING_PCM_16BIT
    )
    val builder = AudioTrack.Builder()
      .setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_GAME)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
      )
      .setAudioFormat(
        AudioFormat.Builder()
          .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
          .setSampleRate(rate)
          .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
          .build()
      )
      .setBufferSizeInBytes(max(minBuf, 4096))
      .setTransferMode(AudioTrack.MODE_STREAM)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      builder.setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY)
    }
    val track = builder.build()
    track.setVolume(if (isMutedState) 0f else 1f)
    track.play()
    audioTrack = track
    audioRunning = true

    thread(name = "nes-audio-thread", isDaemon = true) {
      val chunk = ShortArray(512 * 2)
      while (audioRunning) {
        val frames = NesCoreJni.nativeReadAudioFrames(chunk, 512)
        if (frames > 0) {
          track.write(chunk, 0, frames * 2)
        } else {
          try { Thread.sleep(4) } catch (_: InterruptedException) { break }
        }
      }
    }
  }

  private fun stopAudio() {
    audioRunning = false
    audioTrack?.let {
      try { it.stop(); it.release() } catch (_: Throwable) {}
    }
    audioTrack = null
  }

  // MARK: - Native Android Hardware Gamepad (InputDevice)

  private fun refreshHardwareControllers() {
    var connectedName = ""
    for (id in InputDevice.getDeviceIds()) {
      val dev = InputDevice.getDevice(id) ?: continue
      val src = dev.sources
      if ((src and InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD ||
          (src and InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK) {
        connectedName = dev.name ?: if (gamepadView.localeCode.lowercase().startsWith("zh")) "外接手柄" else "Controller"
        break
      }
    }
    val connected = connectedName.isNotEmpty()
    if (!connected) hwInputActivated = false
    val hideTouch = connected && hwInputActivated
    gamepadView.animate().alpha(if (hideTouch) 0f else 1f).setDuration(180).start()
    onHardwareControllerChange(mapOf("connected" to connected, "name" to connectedName))
  }

  override fun onInputDeviceAdded(deviceId: Int) = refreshHardwareControllers()
  override fun onInputDeviceChanged(deviceId: Int) = refreshHardwareControllers()
  override fun onInputDeviceRemoved(deviceId: Int) {
    hwPadMask = 0
    NesCoreJni.nativeSetHardwarePad(0)
    refreshHardwareControllers()
    if (!isPausedState) {
      setPaused(true)
      onPauseRequested(mapOf("reason" to "controller_disconnected"))
    }
  }

  override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
    val bit = mapKeyCodeToBit(keyCode) ?: return super.onKeyDown(keyCode, event)
    hwPadMask = hwPadMask or bit
    NesCoreJni.nativeSetHardwarePad(hwPadMask)
    gamepadView.externalVisualMask = hwPadMask
    if (!hwInputActivated) {
      hwInputActivated = true
      refreshHardwareControllers()
    }
    return true
  }

  override fun onKeyUp(keyCode: Int, event: KeyEvent): Boolean {
    val bit = mapKeyCodeToBit(keyCode) ?: return super.onKeyUp(keyCode, event)
    hwPadMask = hwPadMask and bit.inv()
    NesCoreJni.nativeSetHardwarePad(hwPadMask)
    gamepadView.externalVisualMask = hwPadMask
    return true
  }

  override fun onGenericMotionEvent(event: MotionEvent): Boolean {
    if ((event.source and InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK) {
      val hx = event.getAxisValue(MotionEvent.AXIS_HAT_X)
      val hy = event.getAxisValue(MotionEvent.AXIS_HAT_Y)
      val lx = event.getAxisValue(MotionEvent.AXIS_X)
      val ly = event.getAxisValue(MotionEvent.AXIS_Y)
      val x = if (kotlin.math.abs(hx) > 0.3f) hx else lx
      val y = if (kotlin.math.abs(hy) > 0.3f) hy else ly
      val dirMask = NesCoreJni.BTN_UP or NesCoreJni.BTN_DOWN or NesCoreJni.BTN_LEFT or NesCoreJni.BTN_RIGHT
      hwPadMask = hwPadMask and dirMask.inv()
      if (x < -0.35f) hwPadMask = hwPadMask or NesCoreJni.BTN_LEFT
      if (x > 0.35f) hwPadMask = hwPadMask or NesCoreJni.BTN_RIGHT
      if (y < -0.35f) hwPadMask = hwPadMask or NesCoreJni.BTN_UP
      if (y > 0.35f) hwPadMask = hwPadMask or NesCoreJni.BTN_DOWN
      NesCoreJni.nativeSetHardwarePad(hwPadMask)
      gamepadView.externalVisualMask = hwPadMask
      return true
    }
    return super.onGenericMotionEvent(event)
  }

  private fun mapKeyCodeToBit(keyCode: Int): Int? = when (keyCode) {
    KeyEvent.KEYCODE_DPAD_UP -> NesCoreJni.BTN_UP
    KeyEvent.KEYCODE_DPAD_DOWN -> NesCoreJni.BTN_DOWN
    KeyEvent.KEYCODE_DPAD_LEFT -> NesCoreJni.BTN_LEFT
    KeyEvent.KEYCODE_DPAD_RIGHT -> NesCoreJni.BTN_RIGHT
    KeyEvent.KEYCODE_BUTTON_B -> NesCoreJni.BTN_A
    KeyEvent.KEYCODE_BUTTON_A -> NesCoreJni.BTN_B
    KeyEvent.KEYCODE_BUTTON_X -> NesCoreJni.BTN_Y
    KeyEvent.KEYCODE_BUTTON_Y -> NesCoreJni.BTN_X
    KeyEvent.KEYCODE_BUTTON_L1 -> NesCoreJni.BTN_L
    KeyEvent.KEYCODE_BUTTON_R1 -> NesCoreJni.BTN_R
    KeyEvent.KEYCODE_BUTTON_L2 -> NesCoreJni.BTN_L2
    KeyEvent.KEYCODE_BUTTON_R2 -> NesCoreJni.BTN_R2
    KeyEvent.KEYCODE_BUTTON_START -> NesCoreJni.BTN_START
    KeyEvent.KEYCODE_BUTTON_SELECT -> NesCoreJni.BTN_SELECT
    else -> null
  }

  private class ScreenCanvasView(context: Context) : View(context) {
    var currentBitmap: Bitmap? = null
    val lensRect = RectF()
    val targetRect = RectF()
    var showLensLip = true
    var wordmark = "POKOBOY · NES"
    private val density = context.resources.displayMetrics.density
    private val lensPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(18, 19, 24) }
    private val ledPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(56, 214, 138) }
    private val labelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.rgb(132, 136, 150)
      textSize = 9.5f * density
      textAlign = Paint.Align.CENTER
      typeface = Typeface.DEFAULT_BOLD
      letterSpacing = 0.22f
    }
    private val pixelPaint = Paint().apply {
      isFilterBitmap = false
      isDither = false
    }

    override fun onDraw(canvas: Canvas) {
      super.onDraw(canvas)
      if (!lensRect.isEmpty) {
        canvas.drawRoundRect(lensRect, 20f * density, 20f * density, lensPaint)
      }
      val bmp = currentBitmap
      if (bmp != null && !targetRect.isEmpty) {
        canvas.drawBitmap(bmp, null, targetRect, pixelPaint)
      }
      if (showLensLip && !lensRect.isEmpty) {
        val lipMidY = (targetRect.bottom + lensRect.bottom) * 0.5f
        canvas.drawCircle(targetRect.left + 8f * density, lipMidY, 2.8f * density, ledPaint)
        val fm = labelPaint.fontMetrics
        canvas.drawText(wordmark, lensRect.centerX(), lipMidY - (fm.ascent + fm.descent) * 0.5f, labelPaint)
      }
    }
  }
}
