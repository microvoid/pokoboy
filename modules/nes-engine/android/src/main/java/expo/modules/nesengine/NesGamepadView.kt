package expo.modules.nesengine

import android.content.Context
import android.content.res.Configuration
import android.graphics.*
import android.os.Build
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.MotionEvent
import android.view.View
import android.view.WindowInsets
import kotlin.math.*

/**
 * 100% Native Android View multi-pointer PokoBoy Handheld Deck with full iOS parity:
 * - Dual-theme physical handheld materiality (Famicom Ceramic Light / Anodized Obsidian Dark)
 * - Unified 4-Button Diamond (X/Y/A/B) + Machined L/R Shoulders default, switchable live to Auto / 2-Btn / 6-Btn
 * - Sculpted 3D cross D-pad with 18% deadzone, +/-4deg hysteresis, +22dp hit apron
 * - Classic -22deg angled rubber SELECT (or MODE / COIN) & START lozenges + machined speaker grille
 * - VibrationEffect.Composition PRIMITIVE_TICK / PRIMITIVE_CLICK haptics
 */
class NesGamepadView(context: Context) : View(context) {
  private enum class DeckKind { TWO_BUTTON, FOUR_DIAMOND, SIX_ARC }

  private data class FaceButtonSpec(
    val cx: Float,
    val cy: Float,
    val radius: Float,
    val label: String,
    val mask: Int,
    val primaryAccent: Boolean
  )

  var onPauseTapped: (() -> Unit)? = null
  var onQuickSaveTapped: (() -> Unit)? = null
  var onRotateTapped: (() -> Unit)? = null
  var onEditLayoutFinished: (() -> Unit)? = null

  var hapticStrength: String = "strong"
  var localeCode: String = "zh-CN"
    set(value) {
      if (field != value) {
        field = value
        invalidate()
      }
    }
  private val isChinese: Boolean get() = localeCode.lowercase().startsWith("zh")

  var systemType: String = "nes"
    set(value) {
      val norm = value.lowercase()
      if (field != norm) {
        field = norm
        recomputeGeometry()
        invalidate()
      }
    }
  var layoutMode: String = "unified4"
    set(value) {
      val norm = value.lowercase()
      if (field != norm) {
        field = norm
        recomputeGeometry()
        invalidate()
      }
    }
  var showTurboButtons: Boolean = true
    set(value) { field = value; invalidate() }
  var isEditLayoutMode: Boolean = false
    set(value) {
      field = value
      if (value) resetAllTouches()
      invalidate()
    }
  var lensFrame = RectF()
    set(value) {
      field.set(value)
      recomputeGeometry()
      invalidate()
    }
  var externalVisualMask: Int = 0
    set(value) {
      if (field != value) {
        field = value
        invalidate()
      }
    }

  private val resolvedDeckKind: DeckKind
    get() = when (layoutMode) {
      "two" -> DeckKind.TWO_BUTTON
      "six" -> DeckKind.SIX_ARC
      "auto" -> when (systemType) {
        "nes", "gb", "gbc", "gba" -> DeckKind.TWO_BUTTON
        "snes" -> DeckKind.FOUR_DIAMOND
        "md", "arcade" -> DeckKind.SIX_ARC
        else -> DeckKind.FOUR_DIAMOND
      }
      else -> DeckKind.FOUR_DIAMOND
    }

  val showsShoulders: Boolean
    get() = when (resolvedDeckKind) {
      DeckKind.FOUR_DIAMOND -> true
      DeckKind.TWO_BUTTON -> (systemType == "gba" || systemType == "snes")
      DeckKind.SIX_ARC -> false
    }

  private val usesTwoButtonStadium: Boolean get() = resolvedDeckKind == DeckKind.TWO_BUTTON

  private val selectLabel: String
    get() = when (systemType) {
      "arcade" -> "COIN"
      "md" -> "MODE"
      else -> "SELECT"
    }

  private val shoulderLMask: Int
    get() = if (systemType == "nes" || systemType == "gb" || systemType == "gbc") {
      NesCoreJni.BTN_TURBO_B
    } else {
      NesCoreJni.BTN_L
    }

  private val shoulderRMask: Int
    get() = if (systemType == "nes" || systemType == "gb" || systemType == "gbc") {
      NesCoreJni.BTN_TURBO_A
    } else {
      NesCoreJni.BTN_R
    }

  private val density = resources.displayMetrics.density
  private fun dp(v: Float) = v * density
  private val isLandscape: Boolean get() = width > height
  private val isDarkTheme: Boolean
    get() = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES

  private var dpadCx = 0f
  private var dpadCy = 0f
  private var dpadR = dp(62f)
  private var abCx = 0f
  private var abCy = 0f
  private var abR = dp(25f)
  private var faceButtons: List<FaceButtonSpec> = emptyList()
  private var turboBCx = 0f
  private var turboBCy = 0f
  private var turboACx = 0f
  private var turboACy = 0f
  private var selectCx = 0f
  private var selectCy = 0f
  private var startCx = 0f
  private var startCy = 0f

  private val shoulderLRect = RectF()
  private val shoulderRRect = RectF()
  private val pauseRect = RectF()
  private val quickSaveRect = RectF()
  private val rotateRect = RectF()
  private val editDoneRect = RectF()
  private val editResetRect = RectF()

  private var dpadPointerId: Int = MotionEvent.INVALID_POINTER_ID
  private var lastDpadDir: Int = 0
  private val otherPointerMasks = HashMap<Int, Int>()
  private var currentTouchMask: Int = 0

  private var draggingCluster: String? = null
  private var dragLastX = 0f
  private var dragLastY = 0f
  private var portraitDpadDx = 0f
  private var portraitDpadDy = 0f
  private var portraitAbDx = 0f
  private var portraitAbDy = 0f
  private var landscapeDpadDx = 0f
  private var landscapeDpadDy = 0f
  private var landscapeAbDx = 0f
  private var landscapeAbDy = 0f

  private val prefs = context.getSharedPreferences("pokoboy_layout_v2", Context.MODE_PRIVATE)
  private val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
    (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
  } else {
    @Suppress("DEPRECATION")
    context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
  }
  private val hasVibrator: Boolean = try { vibrator?.hasVibrator() == true } catch (_: Throwable) { false }
  private var lastHapticUptimeMs: Long = 0L

  private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
  private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
  private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { textAlign = Paint.Align.CENTER }

  init {
    loadAdjustments()
  }

  private fun loadAdjustments() {
    portraitDpadDx = prefs.getFloat("p_dpad_dx", 0f)
    portraitDpadDy = prefs.getFloat("p_dpad_dy", 0f)
    portraitAbDx = prefs.getFloat("p_ab_dx", 0f)
    portraitAbDy = prefs.getFloat("p_ab_dy", 0f)
    landscapeDpadDx = prefs.getFloat("l_dpad_dx", 0f)
    landscapeDpadDy = prefs.getFloat("l_dpad_dy", 0f)
    landscapeAbDx = prefs.getFloat("l_ab_dx", 0f)
    landscapeAbDy = prefs.getFloat("l_ab_dy", 0f)
  }

  private fun saveAdjustments() {
    prefs.edit()
      .putFloat("p_dpad_dx", portraitDpadDx)
      .putFloat("p_dpad_dy", portraitDpadDy)
      .putFloat("p_ab_dx", portraitAbDx)
      .putFloat("p_ab_dy", portraitAbDy)
      .putFloat("l_dpad_dx", landscapeDpadDx)
      .putFloat("l_dpad_dy", landscapeDpadDy)
      .putFloat("l_ab_dx", landscapeAbDx)
      .putFloat("l_ab_dy", landscapeAbDy)
      .apply()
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
    recomputeGeometry()
    invalidate()
    return super.onApplyWindowInsets(insets)
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    recomputeGeometry()
  }

  private fun clamp(v: Float, lo: Float, hi: Float): Float = if (lo > hi) lo else v.coerceIn(lo, hi)

  private fun recomputeGeometry() {
    val w = width.toFloat()
    val h = height.toFloat()
    if (w <= 1f || h <= 1f) return

    val sys = systemInsetsRect()
    val padL = max(sys.left.toFloat(), dp(14f))
    val padR = max(sys.right.toFloat(), dp(14f))
    val padT = max(sys.top.toFloat(), dp(12f))
    val padB = max(sys.bottom.toFloat(), dp(16f))

    shoulderLRect.setEmpty()
    shoulderRRect.setEmpty()

    if (isLandscape) {
      val lensLeft = if (lensFrame.width() > 1f) lensFrame.left else w * 0.21f
      val lensRight = if (lensFrame.width() > 1f) lensFrame.right else w * 0.79f
      val leftGrip = max(dp(92f), lensLeft - padL - dp(10f))
      val rightGrip = max(dp(92f), (w - padR) - lensRight - dp(10f))

      dpadR = min(dp(54f), max(dp(40f), (leftGrip - dp(14f)) * 0.42f))
      abR = when (resolvedDeckKind) {
        DeckKind.TWO_BUTTON -> min(dp(25f), max(dp(19f), (rightGrip - dp(16f)) * 0.195f))
        DeckKind.FOUR_DIAMOND -> min(dp(22f), max(dp(15f), (rightGrip - dp(10f)) / 6.0f))
        DeckKind.SIX_ARC -> min(dp(20f), max(dp(14f), (rightGrip - dp(10f)) / 6.6f))
      }

      val yFactor = if (showsShoulders) 0.58f else 0.54f
      val abSpan = when (resolvedDeckKind) {
        DeckKind.TWO_BUTTON -> abR * 2.35f
        DeckKind.FOUR_DIAMOND -> abR * 2.95f
        DeckKind.SIX_ARC -> abR * 3.25f
      }
      dpadCx = clamp(padL + leftGrip * 0.5f + landscapeDpadDx, padL + dpadR + dp(8f), lensLeft - dpadR - dp(12f))
      dpadCy = clamp(h * yFactor + landscapeDpadDy, dp(84f), h - padB - dpadR - dp(32f))
      abCx = clamp(lensRight + dp(10f) + rightGrip * 0.5f + landscapeAbDx, lensRight + abSpan + dp(6f), w - padR - abSpan - dp(4f))
      abCy = clamp(h * yFactor + landscapeAbDy, dp(84f), h - padB - abSpan - dp(24f))

      val qsX = padL + max(0f, (leftGrip - dp(76f)) * 0.5f)
      quickSaveRect.set(qsX, padT, qsX + dp(76f), padT + dp(28f))
      val pX = lensRight + dp(10f) + max(0f, (rightGrip - dp(76f)) * 0.5f)
      pauseRect.set(pX, padT, pX + dp(76f), padT + dp(28f))
      rotateRect.setEmpty()

      if (showsShoulders) {
        val shW = min(dp(84f), leftGrip - dp(12f))
        val shY = padT + dp(36f)
        val lX = padL + (leftGrip - shW) * 0.5f
        val rX = lensRight + dp(10f) + (rightGrip - shW) * 0.5f
        shoulderLRect.set(lX, shY, lX + shW, shY + dp(26f))
        shoulderRRect.set(rX, shY, rX + shW, shY + dp(26f))
      }

      val metaY = h - padB - dp(24f)
      selectCx = dpadCx; selectCy = metaY
      startCx = abCx; startCy = metaY
    } else {
      val lensBottom = if (lensFrame.height() > 1f) lensFrame.bottom else dp(330f)
      val marginX = dp(18f)
      val barY = lensBottom + dp(12f)
      val barH = dp(30f)
      pauseRect.set(marginX, barY, marginX + dp(76f), barY + barH)
      quickSaveRect.set(w - marginX - dp(76f), barY, w - marginX, barY + barH)
      rotateRect.set(quickSaveRect.left - dp(40f), barY, quickSaveRect.left - dp(8f), barY + barH)

      var controlsTop = barY + barH + dp(18f)
      if (showsShoulders) {
        val shY = barY + barH + dp(18f)
        val shW = min(dp(92f), w * 0.25f)
        val shH = dp(28f)
        shoulderLRect.set(marginX, shY, marginX + shW, shY + shH)
        shoulderRRect.set(w - marginX - shW, shY, w - marginX, shY + shH)
        controlsTop = shY + shH + dp(12f)
      }

      val metaY = h - padB - dp(54f)
      val bandMid = controlsTop + (metaY - controlsTop) * 0.48f

      dpadR = min(dp(63f), max(dp(52f), w * 0.155f))
      abR = min(
        dp(if (usesTwoButtonStadium) 30f else 25f),
        max(dp(22f), w * (if (usesTwoButtonStadium) 0.076f else 0.062f))
      )

      val baseDpadX = max(dpadR + dp(22f), w * 0.255f)
      val baseAbX = min(w - abR * (if (usesTwoButtonStadium) 2.45f else 2.95f) - dp(16f), w * 0.745f)

      dpadCx = clamp(baseDpadX + portraitDpadDx, dpadR + dp(14f), w * 0.44f)
      dpadCy = clamp(bandMid + portraitDpadDy, controlsTop + dpadR + dp(6f), metaY - dpadR - dp(16f))
      abCx = clamp(baseAbX + portraitAbDx, w * 0.56f, w - abR * 2.25f - dp(12f))
      abCy = clamp(bandMid + portraitAbDy, controlsTop + abR + dp(24f), metaY - abR - dp(20f))

      selectCx = w * 0.5f - dp(38f); selectCy = metaY
      startCx = w * 0.5f + dp(38f); startCy = metaY
    }

    buildFaceButtonsLayout()

    editResetRect.set(w * 0.5f - dp(86f), padT + dp(6f), w * 0.5f - dp(8f), padT + dp(40f))
    editDoneRect.set(w * 0.5f + dp(8f), padT + dp(6f), w * 0.5f + dp(86f), padT + dp(40f))
  }

  private fun buildFaceButtonsLayout() {
    val r = abR
    faceButtons = when (resolvedDeckKind) {
      DeckKind.TWO_BUTTON -> {
        val tiltRad = -18.0 * PI / 180.0
        val sep = r * 1.32f
        val bCx = (abCx - cos(tiltRad) * sep).toFloat()
        val bCy = (abCy - sin(tiltRad) * sep).toFloat()
        val aCx = (abCx + cos(tiltRad) * sep).toFloat()
        val aCy = (abCy + sin(tiltRad) * sep).toFloat()

        val nx = sin(tiltRad).toFloat()
        val ny = -cos(tiltRad).toFloat()
        val tDist = r * 1.62f + dp(12f)
        turboBCx = bCx + nx * tDist; turboBCy = bCy + ny * tDist
        turboACx = aCx + nx * tDist; turboACy = aCy + ny * tDist

        listOf(
          FaceButtonSpec(bCx, bCy, r, "B", NesCoreJni.BTN_B, true),
          FaceButtonSpec(aCx, aCy, r, "A", NesCoreJni.BTN_A, true)
        )
      }
      DeckKind.FOUR_DIAMOND -> {
        val d = r * 1.68f
        val isTwoNative = systemType == "nes" || systemType == "gb" || systemType == "gbc" || systemType == "gba"
        val xMask = if (isTwoNative) NesCoreJni.BTN_TURBO_A else NesCoreJni.BTN_X
        val yMask = if (isTwoNative) NesCoreJni.BTN_TURBO_B else NesCoreJni.BTN_Y
        listOf(
          FaceButtonSpec(abCx, abCy - d, r, "X", xMask, false),
          FaceButtonSpec(abCx - d, abCy, r, "Y", yMask, false),
          FaceButtonSpec(abCx + d, abCy, r, "A", NesCoreJni.BTN_A, true),
          FaceButtonSpec(abCx, abCy + d, r, "B", NesCoreJni.BTN_B, true)
        )
      }
      DeckKind.SIX_ARC -> {
        if (systemType == "md") {
          val br = r * 0.92f
          val sr = r * 0.74f
          val dx = br * 2.12f
          val mainY = abCy + br * 0.78f
          val upperY = abCy - br * 1.18f
          listOf(
            FaceButtonSpec(abCx - dx, upperY + dp(8f), sr, "X", NesCoreJni.BTN_L, false),
            FaceButtonSpec(abCx, upperY, sr, "Y", NesCoreJni.BTN_X, false),
            FaceButtonSpec(abCx + dx, upperY - dp(6f), sr, "Z", NesCoreJni.BTN_R, false),
            FaceButtonSpec(abCx - dx, mainY + dp(8f), br, "A", NesCoreJni.BTN_Y, true),
            FaceButtonSpec(abCx, mainY, br, "B", NesCoreJni.BTN_B, true),
            FaceButtonSpec(abCx + dx, mainY - dp(6f), br, "C", NesCoreJni.BTN_A, true)
          )
        } else {
          val br = r * 0.90f
          val dx = br * 2.12f
          val mainY = abCy + br * 0.88f
          val upperY = abCy - br * 1.05f
          listOf(
            FaceButtonSpec(abCx - dx, upperY + dp(6f), br * 0.86f, "4", NesCoreJni.BTN_X, false),
            FaceButtonSpec(abCx, upperY, br * 0.86f, "5", NesCoreJni.BTN_L, false),
            FaceButtonSpec(abCx + dx, upperY - dp(4f), br * 0.86f, "6", NesCoreJni.BTN_R, false),
            FaceButtonSpec(abCx - dx, mainY + dp(6f), br, "1", NesCoreJni.BTN_B, true),
            FaceButtonSpec(abCx, mainY, br, "2", NesCoreJni.BTN_A, true),
            FaceButtonSpec(abCx + dx, mainY - dp(4f), br, "3", NesCoreJni.BTN_Y, true)
          )
        }
      }
    }
  }

  private fun triggerHaptic(isAction: Boolean) {
    if (hapticStrength == "off" || !hasVibrator) return
    val now = SystemClock.uptimeMillis()
    if (now - lastHapticUptimeMs < 18L) return
    lastHapticUptimeMs = now
    val vib = vibrator ?: return
    val strong = hapticStrength == "strong"
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val primitive = if (isAction) VibrationEffect.Composition.PRIMITIVE_CLICK else VibrationEffect.Composition.PRIMITIVE_TICK
        val scale = if (isAction) (if (strong) 0.72f else 0.36f) else (if (strong) 0.45f else 0.22f)
        vib.vibrate(VibrationEffect.startComposition().addPrimitive(primitive, scale).compose())
      } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val ms = if (isAction) (if (strong) 14L else 8L) else (if (strong) 8L else 5L)
        val amp = if (isAction) (if (strong) 180 else 95) else (if (strong) 115 else 65)
        vib.vibrate(VibrationEffect.createOneShot(ms, amp))
      }
    } catch (_: Throwable) {}
  }

  override fun onTouchEvent(event: MotionEvent): Boolean {
    if (isEditLayoutMode) return handleEditTouch(event)
    val actionMasked = event.actionMasked
    val actionIndex = event.actionIndex

    when (actionMasked) {
      MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN -> {
        parent?.requestDisallowInterceptTouchEvent(true)
        val pid = event.getPointerId(actionIndex)
        val x = event.getX(actionIndex)
        val y = event.getY(actionIndex)

        if (hitRectExpanded(pauseRect, x, y, dp(8f))) {
          triggerHaptic(false); resetAllTouches(); onPauseTapped?.invoke(); return true
        }
        if (hitRectExpanded(quickSaveRect, x, y, dp(8f))) {
          triggerHaptic(false); onQuickSaveTapped?.invoke(); return true
        }
        if (!rotateRect.isEmpty && hitRectExpanded(rotateRect, x, y, dp(8f))) {
          triggerHaptic(false); resetAllTouches(); onRotateTapped?.invoke(); return true
        }

        val directBtnMask = computeButtonsAt(x, y)
        if (directBtnMask == 0 &&
          dpadPointerId == MotionEvent.INVALID_POINTER_ID &&
          hypot((x - dpadCx).toDouble(), (y - dpadCy).toDouble()) <= dpadR + dp(40f)
        ) {
          dpadPointerId = pid
          lastDpadDir = computeDpadDir(x, y, lastDpadDir)
        } else {
          otherPointerMasks[pid] = directBtnMask
        }
        commitMask()
      }
      MotionEvent.ACTION_MOVE -> {
        for (i in 0 until event.pointerCount) {
          val pid = event.getPointerId(i)
          val x = event.getX(i); val y = event.getY(i)
          if (pid == dpadPointerId) {
            val dpadDist = hypot((x - dpadCx).toDouble(), (y - dpadCy).toDouble())
            val crossBtn = if (dpadDist > dpadR * 2.2) computeButtonsAt(x, y) else 0
            if (crossBtn != 0) {
              dpadPointerId = MotionEvent.INVALID_POINTER_ID
              lastDpadDir = 0
              otherPointerMasks[pid] = crossBtn
            } else {
              lastDpadDir = computeDpadDir(x, y, lastDpadDir)
            }
          } else {
            val prevMask = otherPointerMasks[pid] ?: 0
            val btnMask = computeButtonsAt(x, y)
            // Allow sliding thumb from outside straight onto the D-pad without lifting!
            if (btnMask == 0 &&
              dpadPointerId == MotionEvent.INVALID_POINTER_ID &&
              prevMask == 0 &&
              hypot((x - dpadCx).toDouble(), (y - dpadCy).toDouble()) <= dpadR + dp(34f)
            ) {
              otherPointerMasks.remove(pid)
              dpadPointerId = pid
              lastDpadDir = computeDpadDir(x, y, lastDpadDir)
            } else {
              otherPointerMasks[pid] = btnMask
            }
          }
        }
        commitMask()
      }
      MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP -> {
        val pid = event.getPointerId(actionIndex)
        if (pid == dpadPointerId) { dpadPointerId = MotionEvent.INVALID_POINTER_ID; lastDpadDir = 0 }
        else otherPointerMasks.remove(pid)
        commitMask()
      }
      MotionEvent.ACTION_CANCEL -> resetAllTouches()
    }
    return true
  }

  private fun handleEditTouch(event: MotionEvent): Boolean {
    val x = event.x; val y = event.y
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        if (editDoneRect.contains(x, y)) { isEditLayoutMode = false; onEditLayoutFinished?.invoke(); return true }
        if (editResetRect.contains(x, y)) {
          if (isLandscape) { landscapeDpadDx = 0f; landscapeDpadDy = 0f; landscapeAbDx = 0f; landscapeAbDy = 0f }
          else { portraitDpadDx = 0f; portraitDpadDy = 0f; portraitAbDx = 0f; portraitAbDy = 0f }
          saveAdjustments(); recomputeGeometry(); invalidate(); return true
        }
        draggingCluster = when {
          hypot((x - dpadCx).toDouble(), (y - dpadCy).toDouble()) <= dpadR + dp(28f) -> "dpad"
          hypot((x - abCx).toDouble(), (y - abCy).toDouble()) <= abR * 3.4f -> "ab"
          else -> null
        }
        dragLastX = x; dragLastY = y
      }
      MotionEvent.ACTION_MOVE -> {
        val dx = x - dragLastX; val dy = y - dragLastY
        dragLastX = x; dragLastY = y
        if (draggingCluster == "dpad") {
          if (isLandscape) { landscapeDpadDx += dx; landscapeDpadDy += dy } else { portraitDpadDx += dx; portraitDpadDy += dy }
          saveAdjustments(); recomputeGeometry(); invalidate()
        } else if (draggingCluster == "ab") {
          if (isLandscape) { landscapeAbDx += dx; landscapeAbDy += dy } else { portraitAbDx += dx; portraitAbDy += dy }
          saveAdjustments(); recomputeGeometry(); invalidate()
        }
      }
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> draggingCluster = null
    }
    return true
  }

  fun resetAllTouches() {
    dpadPointerId = MotionEvent.INVALID_POINTER_ID
    lastDpadDir = 0
    otherPointerMasks.clear()
    commitMask()
  }

  private fun hitRectExpanded(r: RectF, x: Float, y: Float, pad: Float) =
    x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad

  private fun computeDpadDir(x: Float, y: Float, prev: Int): Int {
    val dx = x - dpadCx; val dy = y - dpadCy
    if (hypot(dx.toDouble(), dy.toDouble()) < dpadR * 0.10f) return 0
    var deg = Math.toDegrees(atan2(dy.toDouble(), dx.toDouble())).toFloat()
    if (deg < 0f) deg += 360f
    val wasDiag = ((prev and (NesCoreJni.BTN_UP or NesCoreJni.BTN_DOWN)) != 0) &&
      ((prev and (NesCoreJni.BTN_LEFT or NesCoreJni.BTN_RIGHT)) != 0)
    val cardLim = 45f - (if (wasDiag) 22f else 16f)
    return when {
      deg <= cardLim || deg >= 360f - cardLim -> NesCoreJni.BTN_RIGHT
      deg < 90f - cardLim -> NesCoreJni.BTN_RIGHT or NesCoreJni.BTN_DOWN
      deg <= 90f + cardLim -> NesCoreJni.BTN_DOWN
      deg < 180f - cardLim -> NesCoreJni.BTN_DOWN or NesCoreJni.BTN_LEFT
      deg <= 180f + cardLim -> NesCoreJni.BTN_LEFT
      deg < 270f - cardLim -> NesCoreJni.BTN_LEFT or NesCoreJni.BTN_UP
      deg <= 270f + cardLim -> NesCoreJni.BTN_UP
      else -> NesCoreJni.BTN_UP or NesCoreJni.BTN_RIGHT
    }
  }

  private fun computeButtonsAt(x: Float, y: Float): Int {
    var m = 0
    // Generous overlapping hit zones so sliding onto buttons or rolling thumb B->A never drops input
    val hitScale = when (resolvedDeckKind) {
      DeckKind.TWO_BUTTON -> 1.48f
      DeckKind.FOUR_DIAMOND -> 1.50f
      DeckKind.SIX_ARC -> 1.32f
    }
    for (btn in faceButtons) {
      if (hypot((x - btn.cx).toDouble(), (y - btn.cy).toDouble()) <= btn.radius * hitScale) {
        m = m or btn.mask
      }
    }
    if (usesTwoButtonStadium && hypot((x - abCx).toDouble(), (y - abCy).toDouble()) <= abR * 0.85f) {
      m = m or NesCoreJni.BTN_B or NesCoreJni.BTN_A
    }
    if (usesTwoButtonStadium && showTurboButtons) {
      if (hypot((x - turboBCx).toDouble(), (y - turboBCy).toDouble()) <= dp(28f)) m = m or NesCoreJni.BTN_TURBO_B
      if (hypot((x - turboACx).toDouble(), (y - turboACy).toDouble()) <= dp(28f)) m = m or NesCoreJni.BTN_TURBO_A
    }
    if (!shoulderLRect.isEmpty && hitRectExpanded(shoulderLRect, x, y, dp(18f))) {
      m = m or shoulderLMask
    }
    if (!shoulderRRect.isEmpty && hitRectExpanded(shoulderRRect, x, y, dp(18f))) {
      m = m or shoulderRMask
    }
    if (hypot((x - selectCx).toDouble(), (y - selectCy).toDouble()) <= dp(36f)) m = m or NesCoreJni.BTN_SELECT
    if (hypot((x - startCx).toDouble(), (y - startCy).toDouble()) <= dp(36f)) m = m or NesCoreJni.BTN_START
    return m
  }

  private fun commitMask() {
    var next = lastDpadDir
    for (v in otherPointerMasks.values) next = next or v
    val prev = currentTouchMask
    if (next == prev) return
    currentTouchMask = next
    // Commit atomic bitmask to C++ core FIRST for minimum input latency before haptics & redraw
    NesCoreJni.nativeSetTouchPad(next)
    val dirBits = NesCoreJni.BTN_UP or NesCoreJni.BTN_DOWN or NesCoreJni.BTN_LEFT or NesCoreJni.BTN_RIGHT
    if ((next and dirBits) != (prev and dirBits) && (next and dirBits) != 0) triggerHaptic(false)
    val added = next and prev.inv()
    val actionBits = NesCoreJni.BTN_A or NesCoreJni.BTN_B or NesCoreJni.BTN_X or NesCoreJni.BTN_Y or
      NesCoreJni.BTN_L or NesCoreJni.BTN_R or NesCoreJni.BTN_TURBO_A or NesCoreJni.BTN_TURBO_B
    if ((added and actionBits) != 0) triggerHaptic(true)
    else if ((added and (NesCoreJni.BTN_SELECT or NesCoreJni.BTN_START)) != 0) triggerHaptic(false)
    invalidate()
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    // Always reset shared Paint alpha & shader before drawing — drawSpeakerGrille() uses semi-transparent
    // alpha at the end of each frame, and Android does NOT reset Paint.alpha when a Shader is attached.
    fillPaint.shader = null
    fillPaint.alpha = 255
    strokePaint.alpha = 255
    val vis = currentTouchMask or externalVisualMask
    val dark = isDarkTheme

    // Subtle chassis seam line in portrait
    if (!isLandscape && lensFrame.height() > 1f) {
      val seamY = pauseRect.bottom + dp(10f)
      strokePaint.strokeWidth = dp(1f)
      strokePaint.color = if (dark) Color.argb(140, 0, 0, 0) else Color.argb(85, 158, 152, 138)
      canvas.drawLine(dp(18f), seamY, width - dp(18f), seamY, strokePaint)
      strokePaint.color = if (dark) Color.argb(18, 255, 255, 255) else Color.argb(190, 255, 255, 255)
      canvas.drawLine(dp(18f), seamY + dp(1f), width - dp(18f), seamY + dp(1f), strokePaint)
    }

    drawUtilityPill(canvas, pauseRect, if (isChinese) "暂停" else "Pause", dark)
    drawUtilityPill(canvas, quickSaveRect, if (isChinese) "存档" else "Save", dark)
    if (!rotateRect.isEmpty) drawUtilityPill(canvas, rotateRect, "↻", dark)

    if (!shoulderLRect.isEmpty) {
      drawShoulderTrigger(canvas, shoulderLRect, "L", (vis and shoulderLMask) != 0, dark)
    }
    if (!shoulderRRect.isEmpty) {
      drawShoulderTrigger(canvas, shoulderRRect, "R", (vis and shoulderRMask) != 0, dark)
    }

    drawSculptedDPad(canvas, vis, dark)
    drawSculptedActionDeck(canvas, vis, dark)
    drawAngledMeta(canvas, selectCx, selectCy, selectLabel, (vis and NesCoreJni.BTN_SELECT) != 0, dark)
    drawAngledMeta(canvas, startCx, startCy, "START", (vis and NesCoreJni.BTN_START) != 0, dark)
    drawSpeakerGrille(canvas, dark)

    if (isEditLayoutMode) {
      drawUtilityPill(canvas, editResetRect, if (isChinese) "重置" else "Reset", dark)
      drawUtilityPill(canvas, editDoneRect, if (isChinese) "完成" else "Done", true)
    }
  }

  private fun drawShoulderTrigger(canvas: Canvas, r: RectF, label: String, pressed: Boolean, dark: Boolean) {
    val well = RectF(r.left - dp(2f), r.top - dp(2f), r.right + dp(2f), r.bottom + dp(2f))
    fillPaint.color = if (dark) Color.rgb(13, 14, 18) else Color.rgb(203, 199, 188)
    canvas.drawRoundRect(well, dp(10f), dp(10f), fillPaint)

    val cap = if (pressed) RectF(r.left, r.top + dp(1f), r.right, r.bottom + dp(1f)) else r
    fillPaint.shader = if (pressed) {
      LinearGradient(cap.centerX(), cap.top, cap.centerX(), cap.bottom, Color.rgb(238, 90, 74), Color.rgb(200, 55, 45), Shader.TileMode.CLAMP)
    } else {
      LinearGradient(cap.centerX(), cap.top, cap.centerX(), cap.bottom, Color.rgb(82, 87, 102), Color.rgb(28, 30, 38), Shader.TileMode.CLAMP)
    }
    canvas.drawRoundRect(cap, dp(9f), dp(9f), fillPaint)
    fillPaint.shader = null

    strokePaint.color = Color.argb(if (pressed) 115 else 46, 255, 255, 255)
    strokePaint.strokeWidth = dp(1f)
    canvas.drawRoundRect(cap, dp(9f), dp(9f), strokePaint)

    textPaint.color = Color.rgb(245, 245, 248)
    textPaint.textSize = dp(12f)
    textPaint.typeface = Typeface.DEFAULT_BOLD
    val fm = textPaint.fontMetrics
    canvas.drawText(label, cap.centerX(), cap.centerY() - (fm.ascent + fm.descent) * 0.5f, textPaint)
  }

  private fun drawUtilityPill(canvas: Canvas, r: RectF, label: String, dark: Boolean) {
    fillPaint.shader = LinearGradient(
      r.centerX(), r.top, r.centerX(), r.bottom,
      if (dark) Color.rgb(42, 44, 54) else Color.rgb(246, 245, 240),
      if (dark) Color.rgb(32, 33, 41) else Color.rgb(228, 225, 217),
      Shader.TileMode.CLAMP
    )
    canvas.drawRoundRect(r, r.height() * 0.5f, r.height() * 0.5f, fillPaint)
    fillPaint.shader = null
    strokePaint.color = if (dark) Color.argb(30, 255, 255, 255) else Color.argb(72, 140, 134, 122)
    strokePaint.strokeWidth = dp(1f)
    canvas.drawRoundRect(r, r.height() * 0.5f, r.height() * 0.5f, strokePaint)

    textPaint.color = if (dark) Color.rgb(218, 218, 226) else Color.rgb(56, 56, 64)
    textPaint.textSize = dp(12f)
    textPaint.typeface = Typeface.DEFAULT_BOLD
    val fm = textPaint.fontMetrics
    canvas.drawText(label, r.centerX(), r.centerY() - (fm.ascent + fm.descent) * 0.5f, textPaint)
  }

  private fun drawSculptedDPad(canvas: Canvas, vis: Int, dark: Boolean) {
    fillPaint.alpha = 255
    val dishR = dpadR + dp(if (isLandscape) 8f else 11f)
    fillPaint.shader = LinearGradient(
      dpadCx, dpadCy - dishR, dpadCx, dpadCy + dishR,
      if (dark) Color.rgb(13, 14, 18) else Color.rgb(203, 199, 188),
      if (dark) Color.rgb(24, 25, 31) else Color.rgb(224, 220, 212),
      Shader.TileMode.CLAMP
    )
    canvas.drawCircle(dpadCx, dpadCy, dishR, fillPaint)
    fillPaint.shader = null

    val armThick = dpadR * 0.62f
    val half = armThick * 0.5f
    fillPaint.shader = LinearGradient(
      dpadCx, dpadCy - dpadR, dpadCx, dpadCy + dpadR,
      Color.rgb(56, 58, 68), Color.rgb(33, 34, 42), Shader.TileMode.CLAMP
    )
    canvas.drawRoundRect(dpadCx - half, dpadCy - dpadR, dpadCx + half, dpadCy + dpadR, dp(7f), dp(7f), fillPaint)
    canvas.drawRoundRect(dpadCx - dpadR, dpadCy - half, dpadCx + dpadR, dpadCy + half, dp(7f), dp(7f), fillPaint)
    fillPaint.shader = null

    fillPaint.color = Color.argb(190, 200, 55, 45)
    if ((vis and NesCoreJni.BTN_UP) != 0) canvas.drawRoundRect(dpadCx - half, dpadCy - dpadR, dpadCx + half, dpadCy - half, dp(6f), dp(6f), fillPaint)
    if ((vis and NesCoreJni.BTN_DOWN) != 0) canvas.drawRoundRect(dpadCx - half, dpadCy + half, dpadCx + half, dpadCy + dpadR, dp(6f), dp(6f), fillPaint)
    if ((vis and NesCoreJni.BTN_LEFT) != 0) canvas.drawRoundRect(dpadCx - dpadR, dpadCy - half, dpadCx - half, dpadCy + half, dp(6f), dp(6f), fillPaint)
    if ((vis and NesCoreJni.BTN_RIGHT) != 0) canvas.drawRoundRect(dpadCx + half, dpadCy - half, dpadCx + dpadR, dpadCy + half, dp(6f), dp(6f), fillPaint)

    fillPaint.color = Color.rgb(24, 25, 32)
    canvas.drawCircle(dpadCx, dpadCy, armThick * 0.34f, fillPaint)
  }

  private fun drawSculptedActionDeck(canvas: Canvas, vis: Int, dark: Boolean) {
    fillPaint.alpha = 255
    val wellTop = if (dark) Color.rgb(13, 14, 18) else Color.rgb(203, 199, 188)
    val wellBot = if (dark) Color.rgb(24, 25, 31) else Color.rgb(224, 220, 212)

    when (resolvedDeckKind) {
      DeckKind.TWO_BUTTON -> {
        canvas.save()
        canvas.rotate(-18f, abCx, abCy)
        val cw = abR * 5.05f; val ch = abR * 2.62f
        fillPaint.shader = LinearGradient(abCx, abCy - ch * 0.5f, abCx, abCy + ch * 0.5f, wellTop, wellBot, Shader.TileMode.CLAMP)
        canvas.drawRoundRect(abCx - cw * 0.5f, abCy - ch * 0.5f, abCx + cw * 0.5f, abCy + ch * 0.5f, ch * 0.5f, ch * 0.5f, fillPaint)
        fillPaint.shader = null
        canvas.restore()

        if (showTurboButtons) {
          drawAngledTurbo(canvas, turboBCx, turboBCy, "TB", (vis and NesCoreJni.BTN_TURBO_B) != 0, dark)
          drawAngledTurbo(canvas, turboACx, turboACy, "TA", (vis and NesCoreJni.BTN_TURBO_A) != 0, dark)
        }
      }
      DeckKind.FOUR_DIAMOND -> {
        val dishR = abR * 2.95f
        fillPaint.shader = LinearGradient(abCx, abCy - dishR, abCx, abCy + dishR, wellTop, wellBot, Shader.TileMode.CLAMP)
        canvas.drawCircle(abCx, abCy, dishR, fillPaint)
        fillPaint.shader = null
      }
      DeckKind.SIX_ARC -> {
        val ww = abR * 6.45f; val wh = abR * 4.55f
        fillPaint.shader = LinearGradient(abCx, abCy - wh * 0.5f, abCx, abCy + wh * 0.5f, wellTop, wellBot, Shader.TileMode.CLAMP)
        canvas.drawRoundRect(abCx - ww * 0.5f, abCy - wh * 0.5f, abCx + ww * 0.5f, abCy + wh * 0.5f, dp(24f), dp(24f), fillPaint)
        fillPaint.shader = null
      }
    }

    for (btn in faceButtons) {
      drawDomedButton(canvas, btn.cx, btn.cy, btn.radius, btn.label, (vis and btn.mask) != 0, btn.primaryAccent)
    }
  }

  private fun drawDomedButton(canvas: Canvas, cx: Float, cy: Float, baseR: Float, label: String, pressed: Boolean, primaryAccent: Boolean) {
    fillPaint.alpha = 255
    val r = baseR * if (pressed) 0.94f else 1.0f
    val colors = if (pressed || primaryAccent) {
      intArrayOf(
        if (pressed) Color.rgb(255, 118, 102) else Color.rgb(238, 90, 74),
        Color.rgb(200, 55, 45),
        Color.rgb(138, 28, 22)
      )
    } else {
      intArrayOf(
        Color.rgb(84, 88, 104),
        Color.rgb(50, 54, 66),
        Color.rgb(28, 30, 38)
      )
    }
    fillPaint.shader = RadialGradient(
      cx - r * 0.28f, cy - r * 0.30f, r * 1.25f,
      colors,
      floatArrayOf(0f, 0.58f, 1f),
      Shader.TileMode.CLAMP
    )
    canvas.drawCircle(cx, cy, r, fillPaint)
    fillPaint.shader = null
    strokePaint.color = Color.argb(if (pressed) 130 else 65, 255, 255, 255)
    strokePaint.strokeWidth = dp(1.2f)
    canvas.drawCircle(cx, cy, r, strokePaint)

    textPaint.color = Color.WHITE
    textPaint.textSize = max(dp(12f), r * 0.56f)
    textPaint.typeface = Typeface.DEFAULT_BOLD
    val fm = textPaint.fontMetrics
    canvas.drawText(label, cx, cy - (fm.ascent + fm.descent) * 0.5f, textPaint)
  }

  private fun drawAngledTurbo(canvas: Canvas, cx: Float, cy: Float, label: String, pressed: Boolean, dark: Boolean) {
    canvas.save()
    canvas.rotate(-18f, cx, cy)
    val w = max(dp(30f), abR * 1.1f); val h = dp(14f)
    fillPaint.color = if (pressed) Color.rgb(235, 84, 70) else if (dark) Color.rgb(42, 44, 54) else Color.rgb(238, 235, 228)
    canvas.drawRoundRect(cx - w * 0.5f, cy - h * 0.5f, cx + w * 0.5f, cy + h * 0.5f, h * 0.5f, h * 0.5f, fillPaint)
    textPaint.color = if (pressed) Color.WHITE else if (dark) Color.rgb(160, 162, 174) else Color.rgb(98, 95, 88)
    textPaint.textSize = dp(8.5f)
    textPaint.typeface = Typeface.MONOSPACE
    val fm = textPaint.fontMetrics
    canvas.drawText(label, cx, cy - (fm.ascent + fm.descent) * 0.5f, textPaint)
    canvas.restore()
  }

  private fun drawAngledMeta(canvas: Canvas, cx: Float, cy: Float, label: String, pressed: Boolean, dark: Boolean) {
    val angle = if (isLandscape) -14f else -22f
    val w = dp(if (isLandscape) 44f else 50f); val h = dp(14f)
    canvas.save()
    canvas.rotate(angle, cx, cy)
    fillPaint.color = if (pressed) Color.rgb(200, 55, 45) else if (dark) Color.rgb(56, 58, 68) else Color.rgb(115, 112, 106)
    canvas.drawRoundRect(cx - w * 0.5f, cy - h * 0.5f, cx + w * 0.5f, cy + h * 0.5f, h * 0.5f, h * 0.5f, fillPaint)
    canvas.restore()

    textPaint.color = if (dark) Color.rgb(148, 150, 160) else Color.rgb(102, 99, 92)
    textPaint.textSize = dp(8.5f)
    textPaint.typeface = Typeface.DEFAULT_BOLD
    canvas.drawText(label, cx, cy + h * 0.5f + dp(16f), textPaint)
  }

  private fun drawSpeakerGrille(canvas: Canvas, dark: Boolean) {
    if (isLandscape) return
    val sysB = max(systemInsetsRect().bottom.toFloat(), dp(22f))
    val ox = width - dp(56f); val oy = height - sysB - dp(40f)
    canvas.save()
    canvas.rotate(-26f, ox, oy)
    fillPaint.color = if (dark) Color.argb(180, 0, 0, 0) else Color.argb(150, 92, 88, 80)
    for (i in -2..2) {
      val sx = ox + i * dp(8f)
      canvas.drawRoundRect(sx - dp(1.6f), oy - dp(14f), sx + dp(1.6f), oy + dp(14f), dp(1.6f), dp(1.6f), fillPaint)
    }
    canvas.restore()
  }
}
