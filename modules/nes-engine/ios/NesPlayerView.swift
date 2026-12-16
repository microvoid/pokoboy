import ExpoModulesCore
import GameController
import UIKit

/// Native Multi-System Handheld Player Surface combining:
/// - Sculpted dual-theme physical handheld chassis (Famicom Ceramic Light / Anodized Obsidian Dark)
/// - Machined obsidian glass screen lens with green Power LED & dynamic console silkscreen wordmark
/// - Native pacing for FCEUmm (NES), mGBA (GBA/GBC/GB), Snes9x (SNES), Genesis Plus GX (MD/SMS), FBNeo (Arcade)
/// - Dynamic viewport aspect ratio (4:3, 3:2, 10:9, 3:4 vertical arcade) with crisp nearest-neighbor scaling
/// - 100% Native UIKit dynamic-morphing NesGamepadView + CoreHaptics + GCController / GCKeyboard
final class NesPlayerView: ExpoView {
  static weak var activeInstance: NesPlayerView?

  // Expo view events
  let onPauseRequested = EventDispatcher()
  let onQuickSaveRequested = EventDispatcher()
  let onRotateRequested = EventDispatcher()
  let onHardwareControllerChange = EventDispatcher()
  let onLayoutEditFinished = EventDispatcher()
  let onRomStatusChange = EventDispatcher()

  // Visual layers
  private let chassisGradient = CAGradientLayer()
  private let lensView = UIView()
  private let lensGradient = CAGradientLayer()
  private let powerLedDot = UIView()
  private let powerLabel = UILabel()
  private let lensWordmark = UILabel()
  private let bezelView = UIView()
  private let screenLayer = CALayer()
  private let gamepadView = NesGamepadView()
  private let controllerBanner = UILabel()
  private let tapShowControlsRecognizer = UITapGestureRecognizer()

  // Emulation state
  private let audioEngine = NesAudioEngine()
  private var displayLink: CADisplayLink?
  private var lastTickTimestamp: CFTimeInterval = 0
  private var frameAccumulator: Double = 0
  private var targetFrameDuration: Double = 1.0 / 60.0
  private var currentAspectRatio: CGFloat = 4.0 / 3.0
  private var frameBuffer = [UInt8](repeating: 0, count: Int(NES_MAX_WIDTH * NES_MAX_HEIGHT * 4))
  private var lastFrameWidth: Int = 256
  private var lastFrameHeight: Int = 224
  private var lastBrightThumbnail: CGImage?

  // State props synced from RN shell
  private var currentRomPath: String = ""
  private var requestedSystem: String = "auto"
  private var activeSystemKind: RetroSystemKind = .nes
  private var isPausedState: Bool = false
  private var isMutedState: Bool = false
  private var localeCode: String = "zh-CN"
  private var isChinese: Bool { localeCode.lowercased().hasPrefix("zh") }
  private var hasHardwareController: Bool = false
  private var hardwareControllerActiveInput: Bool = false
  private var forceShowTouchWithController: Bool = false

  // Hardware controller & keyboard bitmasks
  private var gcPadMask: UInt16 = 0
  private var kbPadMask: UInt16 = 0
#if DEBUG
  private var replaySchedule: [UInt16] = []
  private var replayCursor: Int = 0
#endif

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    setupView()
    setupHardwareControllers()
    NesPlayerView.activeInstance = self
    if #available(iOS 17.0, *) {
      registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (self: NesPlayerView, _) in
        self.applyChassisAppearance()
      }
    }
  }

  override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
    super.traitCollectionDidChange(previousTraitCollection)
    if previousTraitCollection?.userInterfaceStyle != traitCollection.userInterfaceStyle {
      applyChassisAppearance()
    }
  }

  private func setupView() {
    chassisGradient.startPoint = CGPoint(x: 0.5, y: 0.0)
    chassisGradient.endPoint = CGPoint(x: 0.5, y: 1.0)
    layer.insertSublayer(chassisGradient, at: 0)

    lensView.layer.cornerRadius = 20
    lensView.layer.masksToBounds = false
    lensView.layer.shadowColor = UIColor.black.cgColor
    lensView.layer.shadowOffset = CGSize(width: 0, height: 6)
    lensView.layer.shadowRadius = 14
    lensView.layer.shadowOpacity = 0.28
    addSubview(lensView)

    lensGradient.cornerRadius = 20
    lensGradient.masksToBounds = true
    lensGradient.colors = [
      UIColor(red: 0.098, green: 0.102, blue: 0.125, alpha: 1).cgColor,
      UIColor(red: 0.055, green: 0.058, blue: 0.072, alpha: 1).cgColor,
    ]
    lensGradient.startPoint = CGPoint(x: 0.5, y: 0.0)
    lensGradient.endPoint = CGPoint(x: 0.5, y: 1.0)
    lensGradient.borderWidth = 1.0
    lensGradient.borderColor = UIColor(white: 1.0, alpha: 0.12).cgColor
    lensView.layer.insertSublayer(lensGradient, at: 0)

    bezelView.backgroundColor = .black
    bezelView.layer.cornerRadius = 6
    bezelView.layer.masksToBounds = true
    bezelView.layer.borderWidth = 1.0
    bezelView.layer.borderColor = UIColor(white: 1.0, alpha: 0.08).cgColor
    lensView.addSubview(bezelView)

    screenLayer.magnificationFilter = .nearest
    screenLayer.minificationFilter = .nearest
    screenLayer.contentsGravity = .resize
    screenLayer.backgroundColor = UIColor.black.cgColor
    bezelView.layer.addSublayer(screenLayer)

    powerLedDot.backgroundColor = UIColor(red: 0.22, green: 0.84, blue: 0.54, alpha: 1)
    powerLedDot.layer.cornerRadius = 2.75
    powerLedDot.layer.shadowColor = UIColor(red: 0.22, green: 0.84, blue: 0.54, alpha: 1).cgColor
    powerLedDot.layer.shadowRadius = 4
    powerLedDot.layer.shadowOpacity = 0.85
    powerLedDot.layer.shadowOffset = .zero
    lensView.addSubview(powerLedDot)

    powerLabel.text = "POWER"
    powerLabel.font = .systemFont(ofSize: 7.5, weight: .bold)
    powerLabel.textColor = UIColor(white: 0.48, alpha: 1)
    lensView.addSubview(powerLabel)

    updateLensWordmark()
    lensWordmark.textAlignment = .center
    lensView.addSubview(lensWordmark)

    gamepadView.onPauseTapped = { [weak self] in
      self?.setPaused(true)
      self?.onPauseRequested([:])
    }
    gamepadView.onQuickSaveTapped = { [weak self] in
      self?.onQuickSaveRequested([:])
    }
    gamepadView.onRotateTapped = { [weak self] in
      self?.onRotateRequested([:])
    }
    gamepadView.onEditLayoutFinished = { [weak self] in
      self?.onLayoutEditFinished([:])
    }
    addSubview(gamepadView)

    controllerBanner.backgroundColor = UIColor(red: 0.11, green: 0.12, blue: 0.15, alpha: 0.94)
    controllerBanner.textColor = UIColor(white: 0.96, alpha: 1)
    controllerBanner.font = .systemFont(ofSize: 12, weight: .semibold)
    controllerBanner.textAlignment = .center
    controllerBanner.layer.cornerRadius = 14
    controllerBanner.layer.masksToBounds = true
    controllerBanner.alpha = 0
    addSubview(controllerBanner)

    tapShowControlsRecognizer.addTarget(self, action: #selector(handleScreenTapWhileControllerConnected))
    bezelView.addGestureRecognizer(tapShowControlsRecognizer)

    applyChassisAppearance()
  }

  private func updateLensWordmark() {
    let badgeAttr: [NSAttributedString.Key: Any] = [
      .font: UIFont.systemFont(ofSize: 9.5, weight: .bold),
      .foregroundColor: UIColor(white: 0.52, alpha: 1),
      .kern: 1.8,
    ]
    lensWordmark.attributedText = NSAttributedString(string: activeSystemKind.wordmark, attributes: badgeAttr)
  }

  private func applyChassisAppearance() {
    let isDark = (traitCollection.userInterfaceStyle == .dark)
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    if isDark {
      chassisGradient.colors = [
        UIColor(red: 0.118, green: 0.125, blue: 0.153, alpha: 1).cgColor,
        UIColor(red: 0.075, green: 0.080, blue: 0.098, alpha: 1).cgColor,
      ]
      lensView.layer.shadowOpacity = 0.52
      lensGradient.borderColor = UIColor(white: 1.0, alpha: 0.13).cgColor
    } else {
      chassisGradient.colors = [
        UIColor(red: 0.937, green: 0.929, blue: 0.902, alpha: 1).cgColor,
        UIColor(red: 0.882, green: 0.869, blue: 0.831, alpha: 1).cgColor,
      ]
      lensView.layer.shadowOpacity = 0.22
      lensGradient.borderColor = UIColor(white: 0.0, alpha: 0.12).cgColor
    }
    CATransaction.commit()
    gamepadView.redrawControls()
  }

  @objc private func handleScreenTapWhileControllerConnected() {
    guard hasHardwareController && hardwareControllerActiveInput else { return }
    setPaused(true)
    onPauseRequested([:])
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil {
      NesPlayerView.activeInstance = self
      applyChassisAppearance()
      startDisplayLoop()
      if !isPausedState && NesCoreBridge.isLoaded() {
        audioEngine.start(sampleRate: Double(NesCoreBridge.sampleRate()))
      }
    } else {
      stopDisplayLoop()
      audioEngine.stop()
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let w = bounds.width
    let h = bounds.height
    guard w > 1, h > 1 else { return }

    let insets = safeAreaInsets
    let isLandscape = w > h
    let aspect = max(0.68, min(1.78, currentAspectRatio))

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    chassisGradient.frame = bounds
    CATransaction.commit()

    if isLandscape {
      let topPad = max(insets.top, 8)
      let bottomPad = max(insets.bottom, 8)
      let lensAvailH = max(140, h - topPad - bottomPad)
      let lensPadV: CGFloat = 10
      let lensPadH: CGFloat = 12
      let maxScreenH = max(120, lensAvailH - lensPadV * 2)
      let maxScreenW = max(160, w - max(insets.left, 16) - max(insets.right, 16) - 252)

      var screenW = min(maxScreenW, maxScreenH * aspect)
      var screenH = screenW / aspect
      if screenH > maxScreenH {
        screenH = maxScreenH
        screenW = screenH * aspect
      }

      let lensW = screenW + lensPadH * 2
      let lensH = screenH + lensPadV * 2
      lensView.frame = CGRect(
        x: (w - lensW) * 0.5,
        y: topPad + (lensAvailH - lensH) * 0.5,
        width: lensW,
        height: lensH
      )
      bezelView.frame = CGRect(x: lensPadH, y: lensPadV, width: screenW, height: screenH)
      powerLedDot.isHidden = true
      powerLabel.isHidden = true
      lensWordmark.isHidden = true
    } else {
      let topY = max(insets.top, 16) + 6
      let lensSideInset: CGFloat = 12
      let lensInnerHPad: CGFloat = 12
      let lensInnerTopPad: CGFloat = 12
      let lensBottomLip: CGFloat = 28

      let maxLensW = w - lensSideInset * 2
      let maxScreenW = maxLensW - lensInnerHPad * 2
      let maxScreenH = h * (gamepadView.showsShoulders ? 0.34 : 0.36)

      var screenW = min(maxScreenW, maxScreenH * aspect)
      var screenH = screenW / aspect
      if screenH > maxScreenH {
        screenH = maxScreenH
        screenW = screenH * aspect
      }

      // Keep outer obsidian glass lens wide & architectural even on square/tall screens (GB/GBC/vertical arcade)
      let lensW = max(min(maxLensW, maxScreenW + lensInnerHPad * 2), screenW + lensInnerHPad * 2)
      let lensH = lensInnerTopPad + screenH + lensBottomLip
      lensView.frame = CGRect(x: (w - lensW) * 0.5, y: topY, width: lensW, height: lensH)
      bezelView.frame = CGRect(x: (lensW - screenW) * 0.5, y: lensInnerTopPad, width: screenW, height: screenH)

      let lipMidY = lensInnerTopPad + screenH + lensBottomLip * 0.5
      powerLedDot.isHidden = false
      powerLabel.isHidden = false
      lensWordmark.isHidden = false
      powerLedDot.frame = CGRect(x: lensInnerHPad + 4, y: lipMidY - 2.75, width: 5.5, height: 5.5)
      powerLabel.frame = CGRect(x: powerLedDot.frame.maxX + 5, y: lipMidY - 6, width: 42, height: 12)
      lensWordmark.frame = CGRect(x: (lensW - 204) * 0.5, y: lipMidY - 7, width: 204, height: 14)
    }

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    lensGradient.frame = lensView.bounds
    screenLayer.frame = bezelView.bounds
    CATransaction.commit()

    gamepadView.lensFrameInSelf = lensView.frame
    gamepadView.frame = bounds
    gamepadView.setNeedsLayout()
    gamepadView.layoutIfNeeded()
    gamepadView.redrawControls()

    controllerBanner.frame = CGRect(x: (w - 230) * 0.5, y: max(insets.top, 10) + 8, width: 230, height: 28)
  }

  // MARK: - Props & Imperative API

  func setGamepadLayout(_ mode: String) {
    gamepadView.layoutMode = GamepadLayoutMode(rawValue: mode) ?? .unified4
    setNeedsLayout()
    layoutIfNeeded()
  }

  func setSystemType(_ system: String) {
    let normalized = system.lowercased()
    requestedSystem = normalized.isEmpty ? "auto" : normalized
    if let kind = RetroSystemKind(rawValue: normalized), kind != activeSystemKind {
      activeSystemKind = kind
      gamepadView.systemKind = kind
      updateLensWordmark()
      setNeedsLayout()
    }
  }

  func setRomPath(_ path: String) {
    guard !path.isEmpty, path != currentRomPath else { return }
    currentRomPath = path
    lastBrightThumbnail = nil
    let sysDir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?.path ?? NSTemporaryDirectory()
    _ = NesCoreBridge.initialize(withSystemDir: sysDir)
    let ok = NesCoreBridge.loadRom(atPath: path, system: requestedSystem)
    if ok {
      let resolvedSys = NesCoreBridge.activeSystem()
      if let kind = RetroSystemKind(rawValue: resolvedSys) {
        activeSystemKind = kind
        gamepadView.systemKind = kind
        updateLensWordmark()
      }
      let fps = NesCoreBridge.targetFps()
      targetFrameDuration = fps > 10.0 ? (1.0 / fps) : (1.0 / 60.0)
      let ratio = CGFloat(NesCoreBridge.aspectRatio())
      currentAspectRatio = ratio > 0.2 ? ratio : (4.0 / 3.0)
      setNeedsLayout()
      layoutIfNeeded()

#if DEBUG
      loadDebugReplayIfPresent()
      if replaySchedule.isEmpty {
        for _ in 0..<4 { NesCoreBridge.stepFrame() }
      }
#else
      for _ in 0..<3 { NesCoreBridge.stepFrame() }
#endif
      renderLatestFrame()
      if !isPausedState {
        audioEngine.start(sampleRate: Double(NesCoreBridge.sampleRate()))
        audioEngine.setMuted(isMutedState)
      }
      onRomStatusChange([
        "loaded": true,
        "path": path,
        "system": resolvedSys,
        "core": NesCoreBridge.activeCoreName(),
      ])
    } else {
      onRomStatusChange(["loaded": false, "path": path, "error": "Failed to load ROM"])
    }
  }

  func setPaused(_ paused: Bool) {
    isPausedState = paused
    if paused {
      gamepadView.resetAllTouches()
      audioEngine.stop()
      NesCoreBridge.clearAudio()
    } else if window != nil && NesCoreBridge.isLoaded() {
      lastTickTimestamp = 0
      frameAccumulator = 0
      audioEngine.start(sampleRate: Double(NesCoreBridge.sampleRate()))
      audioEngine.setMuted(isMutedState)
    }
  }

  func setMuted(_ muted: Bool) {
    isMutedState = muted
    audioEngine.setMuted(muted)
  }

  func setHapticStrength(_ mode: String) {
    gamepadView.hapticStrength = HapticStrength(rawValue: mode) ?? .strong
  }

  func setShowTurbo(_ show: Bool) {
    gamepadView.showTurboButtons = show
  }

  func setEditLayoutMode(_ enabled: Bool) {
    gamepadView.isEditLayoutMode = enabled
  }

  func setLocale(_ code: String) {
    localeCode = code.isEmpty ? "en" : code
    gamepadView.localeCode = localeCode
  }

  func resetGame() {
    NesCoreBridge.reset()
    NesCoreBridge.clearAudio()
    NesCoreBridge.stepFrame()
    renderLatestFrame()
  }

  func saveState(toPath path: String) -> Bool {
    return NesCoreBridge.saveState(toPath: path)
  }

  func loadState(fromPath path: String) -> Bool {
    let ok = NesCoreBridge.loadState(fromPath: path)
    if ok {
      NesCoreBridge.clearAudio()
      NesCoreBridge.stepFrame()
      renderLatestFrame()
    }
    return ok
  }

  func captureThumbnail(toPath path: String) -> Bool {
    let candidate = makeCurrentCGImage()
    let img = (candidate != nil && isCurrentFrameVisiblyLit()) ? candidate : (lastBrightThumbnail ?? candidate)
    guard let finalImg = img else { return false }
    let uiImage = UIImage(cgImage: finalImg)
    guard let png = uiImage.pngData() else { return false }
    do {
      try png.write(to: URL(fileURLWithPath: path), options: .atomic)
      return true
    } catch {
      return false
    }
  }

  private func isCurrentFrameVisiblyLit() -> Bool {
    let pxCount = lastFrameWidth * lastFrameHeight
    guard pxCount > 0 else { return false }
    let stridePx = max(1, pxCount / 512)
    var lit = 0
    var sampled = 0
    var i = 0
    while i < pxCount {
      let off = i * 4
      if frameBuffer[off] > 12 || frameBuffer[off + 1] > 12 || frameBuffer[off + 2] > 12 {
        lit += 1
      }
      sampled += 1
      i += stridePx
    }
    return sampled > 0 && Double(lit) / Double(sampled) > 0.02
  }

  func injectHardwareMask(_ mask: UInt16) {
    gcPadMask = mask
    syncHardwareMask()
  }

  // MARK: - Frame Display Loop

  private func startDisplayLoop() {
    guard displayLink == nil else { return }
    let link = CADisplayLink(target: self, selector: #selector(onDisplayTick(_:)))
    if #available(iOS 15.0, *) {
      link.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 60, preferred: 60)
    } else {
      link.preferredFramesPerSecond = 60
    }
    link.add(to: .main, forMode: .common)
    displayLink = link
    lastTickTimestamp = 0
    frameAccumulator = 0
  }

  private func stopDisplayLoop() {
    displayLink?.invalidate()
    displayLink = nil
  }

  @objc private func onDisplayTick(_ link: CADisplayLink) {
    guard !isPausedState, !gamepadView.isEditLayoutMode, NesCoreBridge.isLoaded() else {
      lastTickTimestamp = link.timestamp
      return
    }

    if lastTickTimestamp == 0 {
      lastTickTimestamp = link.timestamp
      stepOneFrameWithReplay()
      renderLatestFrame()
      return
    }

    var dt = link.timestamp - lastTickTimestamp
    lastTickTimestamp = link.timestamp
    if dt > 0.05 { dt = targetFrameDuration }

    frameAccumulator += dt
    var stepped = false
    var maxSteps = 2
    while frameAccumulator >= targetFrameDuration * 0.9 && maxSteps > 0 {
      stepOneFrameWithReplay()
      frameAccumulator -= targetFrameDuration
      stepped = true
      maxSteps -= 1
    }
    if frameAccumulator < 0 { frameAccumulator = 0 }

    if stepped {
      renderLatestFrame()
    }
  }

  private func stepOneFrameWithReplay() {
#if DEBUG
    if replayCursor < replaySchedule.count {
      let m = replaySchedule[replayCursor]
      replayCursor += 1
      NesCoreBridge.setHardwarePadMask(m)
      gamepadView.externalVisualMask = m
      if replayCursor == replaySchedule.count {
        NesCoreBridge.setHardwarePadMask(0)
        gamepadView.externalVisualMask = 0
      }
    }
#endif
    NesCoreBridge.stepFrame()
  }

#if DEBUG
  private func loadDebugReplayIfPresent() {
    replaySchedule.removeAll()
    replayCursor = 0
    let path = "/tmp/nes_pocket_replay.txt"
    guard let text = try? String(contentsOfFile: path, encoding: .utf8) else { return }
    var schedule: [UInt16] = []
    for rawLine in text.split(separator: "\n") {
      let parts = rawLine.split(whereSeparator: { $0.isWhitespace })
      if parts.count >= 2, let dur = Int(parts[0]), let mask = UInt16(parts[1]), dur > 0 {
        schedule.append(contentsOf: repeatElement(mask, count: min(dur, 10000)))
      }
    }
    replaySchedule = schedule
    try? FileManager.default.removeItem(atPath: path)
  }
#endif

  private func makeCurrentCGImage() -> CGImage? {
    var w: Int32 = 0
    var h: Int32 = 0
    let ok = frameBuffer.withUnsafeMutableBytes { raw -> Bool in
      guard let base = raw.baseAddress else { return false }
      return NesCoreBridge.copyFrameRgba(toBuffer: base, width: &w, height: &h)
    }
    guard ok, w > 0, h > 0 else { return nil }
    lastFrameWidth = Int(w)
    lastFrameHeight = Int(h)

    let byteCount = lastFrameWidth * lastFrameHeight * 4
    let data = Data(bytes: frameBuffer, count: byteCount)
    guard let provider = CGDataProvider(data: data as CFData) else { return nil }
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    let bitmapInfo = CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue)
    return CGImage(
      width: lastFrameWidth,
      height: lastFrameHeight,
      bitsPerComponent: 8,
      bitsPerPixel: 32,
      bytesPerRow: lastFrameWidth * 4,
      space: colorSpace,
      bitmapInfo: bitmapInfo,
      provider: provider,
      decode: nil,
      shouldInterpolate: false,
      intent: .defaultIntent
    )
  }

  private func renderLatestFrame() {
    guard let cgImage = makeCurrentCGImage() else { return }
    if isCurrentFrameVisiblyLit() {
      lastBrightThumbnail = cgImage
    }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    screenLayer.contents = cgImage
    CATransaction.commit()
  }

  // MARK: - Native Hardware Controller (GCController) & Keyboard (GCKeyboard)

  private func setupHardwareControllers() {
    NotificationCenter.default.addObserver(
      self, selector: #selector(handleControllerConnected(_:)),
      name: .GCControllerDidConnect, object: nil
    )
    NotificationCenter.default.addObserver(
      self, selector: #selector(handleControllerDisconnected(_:)),
      name: .GCControllerDidDisconnect, object: nil
    )
    NotificationCenter.default.addObserver(
      self, selector: #selector(handleKeyboardConnected(_:)),
      name: .GCKeyboardDidConnect, object: nil
    )

    for controller in GCController.controllers() {
      bindController(controller)
    }
    if let kb = GCKeyboard.coalesced {
      bindKeyboard(kb)
    }
    updateHardwareControllerPresentation(notifyName: GCController.controllers().first?.vendorName)
  }

  @objc private func handleControllerConnected(_ note: Notification) {
    if let controller = note.object as? GCController {
      bindController(controller)
      updateHardwareControllerPresentation(notifyName: controller.vendorName ?? (isChinese ? "外接手柄" : "Controller"))
    }
  }

  @objc private func handleControllerDisconnected(_ note: Notification) {
    gcPadMask = 0
    syncHardwareMask()
    let remaining = GCController.controllers().first
    updateHardwareControllerPresentation(notifyName: remaining?.vendorName)
    if remaining == nil && !isPausedState {
      setPaused(true)
      onPauseRequested(["reason": "controller_disconnected"])
    }
  }

  @objc private func handleKeyboardConnected(_ note: Notification) {
    if let kb = note.object as? GCKeyboard {
      bindKeyboard(kb)
    }
  }

  private func bindController(_ controller: GCController) {
    if let ext = controller.extendedGamepad {
      ext.valueChangedHandler = { [weak self] pad, _ in
        var m: UInt16 = 0
        if pad.dpad.up.isPressed || pad.leftThumbstick.yAxis.value > 0.35 { m |= NesButtonMask.up.rawValue }
        if pad.dpad.down.isPressed || pad.leftThumbstick.yAxis.value < -0.35 { m |= NesButtonMask.down.rawValue }
        if pad.dpad.left.isPressed || pad.leftThumbstick.xAxis.value < -0.35 { m |= NesButtonMask.left.rawValue }
        if pad.dpad.right.isPressed || pad.leftThumbstick.xAxis.value > 0.35 { m |= NesButtonMask.right.rawValue }
        if pad.buttonB.isPressed { m |= NesButtonMask.a.rawValue }
        if pad.buttonA.isPressed { m |= NesButtonMask.b.rawValue }
        if pad.buttonX.isPressed { m |= NesButtonMask.y.rawValue }
        if pad.buttonY.isPressed { m |= NesButtonMask.x.rawValue }
        if pad.leftShoulder.isPressed { m |= NesButtonMask.l.rawValue }
        if pad.rightShoulder.isPressed { m |= NesButtonMask.r.rawValue }
        if pad.leftTrigger.isPressed { m |= NesButtonMask.l2.rawValue }
        if pad.rightTrigger.isPressed { m |= NesButtonMask.r2.rawValue }
        if pad.buttonMenu.isPressed { m |= NesButtonMask.start.rawValue }
        if pad.buttonOptions?.isPressed == true { m |= NesButtonMask.select.rawValue }
        self?.gcPadMask = m
        self?.syncHardwareMask()
        if m != 0 {
          DispatchQueue.main.async {
            let fallback = (self?.isChinese ?? true) ? "外接手柄" : "Controller"
            self?.activateHardwareControllerOverlay(name: controller.vendorName ?? fallback)
          }
        }
      }
    } else if let micro = controller.microGamepad {
      micro.valueChangedHandler = { [weak self] pad, _ in
        var m: UInt16 = 0
        if pad.dpad.up.isPressed { m |= NesButtonMask.up.rawValue }
        if pad.dpad.down.isPressed { m |= NesButtonMask.down.rawValue }
        if pad.dpad.left.isPressed { m |= NesButtonMask.left.rawValue }
        if pad.dpad.right.isPressed { m |= NesButtonMask.right.rawValue }
        if pad.buttonA.isPressed { m |= NesButtonMask.a.rawValue }
        if pad.buttonX.isPressed { m |= NesButtonMask.b.rawValue }
        if pad.buttonMenu.isPressed { m |= NesButtonMask.start.rawValue }
        self?.gcPadMask = m
        self?.syncHardwareMask()
        if m != 0 {
          DispatchQueue.main.async {
            let fallback = (self?.isChinese ?? true) ? "外接手柄" : "Controller"
            self?.activateHardwareControllerOverlay(name: controller.vendorName ?? fallback)
          }
        }
      }
    }
  }

  private func bindKeyboard(_ keyboard: GCKeyboard) {
    keyboard.keyboardInput?.keyChangedHandler = { [weak self] input, _, _, _ in
      guard let self = self else { return }
      var m: UInt16 = 0
      if input.button(forKeyCode: .upArrow)?.isPressed == true || input.button(forKeyCode: .keyW)?.isPressed == true { m |= NesButtonMask.up.rawValue }
      if input.button(forKeyCode: .downArrow)?.isPressed == true || input.button(forKeyCode: .keyS)?.isPressed == true { m |= NesButtonMask.down.rawValue }
      if input.button(forKeyCode: .leftArrow)?.isPressed == true || input.button(forKeyCode: .keyA)?.isPressed == true { m |= NesButtonMask.left.rawValue }
      if input.button(forKeyCode: .rightArrow)?.isPressed == true || input.button(forKeyCode: .keyD)?.isPressed == true { m |= NesButtonMask.right.rawValue }
      if input.button(forKeyCode: .keyX)?.isPressed == true || input.button(forKeyCode: .keyK)?.isPressed == true { m |= NesButtonMask.a.rawValue }
      if input.button(forKeyCode: .keyZ)?.isPressed == true || input.button(forKeyCode: .keyJ)?.isPressed == true { m |= NesButtonMask.b.rawValue }
      if input.button(forKeyCode: .keyC)?.isPressed == true || input.button(forKeyCode: .keyI)?.isPressed == true { m |= NesButtonMask.x.rawValue }
      if input.button(forKeyCode: .keyV)?.isPressed == true || input.button(forKeyCode: .keyU)?.isPressed == true { m |= NesButtonMask.y.rawValue }
      if input.button(forKeyCode: .keyQ)?.isPressed == true { m |= NesButtonMask.l.rawValue }
      if input.button(forKeyCode: .keyE)?.isPressed == true { m |= NesButtonMask.r.rawValue }
      if input.button(forKeyCode: .returnOrEnter)?.isPressed == true { m |= NesButtonMask.start.rawValue }
      if input.button(forKeyCode: .rightShift)?.isPressed == true || input.button(forKeyCode: .tab)?.isPressed == true { m |= NesButtonMask.select.rawValue }
      if input.button(forKeyCode: .escape)?.isPressed == true && !self.isPausedState {
        DispatchQueue.main.async {
          self.setPaused(true)
          self.onPauseRequested([:])
        }
      }
      self.kbPadMask = m
      self.syncHardwareMask()
    }
  }

  private func syncHardwareMask() {
    let combined = gcPadMask | kbPadMask
    NesCoreBridge.setHardwarePadMask(combined)
    DispatchQueue.main.async { [weak self] in
      self?.gamepadView.externalVisualMask = combined
    }
  }

  private func activateHardwareControllerOverlay(name: String) {
    guard !hardwareControllerActiveInput else { return }
    hardwareControllerActiveInput = true
    updateHardwareControllerPresentation(notifyName: name)
  }

  private func updateHardwareControllerPresentation(notifyName: String?) {
    let realControllers = GCController.controllers().filter { $0.extendedGamepad != nil || $0.microGamepad != nil }
    let connected = !realControllers.isEmpty
    if !connected {
      hardwareControllerActiveInput = false
    }
    hasHardwareController = connected
    onHardwareControllerChange([
      "connected": connected,
      "name": notifyName ?? "",
    ])

    let hideTouch = connected && hardwareControllerActiveInput && !forceShowTouchWithController
    UIView.animate(withDuration: 0.18) {
      self.gamepadView.alpha = hideTouch ? 0.0 : 1.0
      self.gamepadView.isUserInteractionEnabled = !hideTouch
    }

    if hideTouch, let name = notifyName, !name.isEmpty {
      controllerBanner.text = isChinese ? "已连接手柄 · \(name)" : "Controller · \(name)"
      UIView.animate(withDuration: 0.2) {
        self.controllerBanner.alpha = 1.0
      } completion: { _ in
        UIView.animate(withDuration: 0.35, delay: 2.0) {
          self.controllerBanner.alpha = 0.0
        }
      }
    }
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
    stopDisplayLoop()
    audioEngine.stop()
  }
}
