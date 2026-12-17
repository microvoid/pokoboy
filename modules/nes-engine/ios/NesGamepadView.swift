import CoreHaptics
import UIKit

// Mirrors NesCoreWrapper.h 16-bit multi-system controller bitmask
struct NesButtonMask: OptionSet {
  let rawValue: UInt16

  static let b      = NesButtonMask(rawValue: 1 << 0)
  static let y      = NesButtonMask(rawValue: 1 << 1)
  static let select = NesButtonMask(rawValue: 1 << 2) // Also Arcade COIN
  static let start  = NesButtonMask(rawValue: 1 << 3)
  static let up     = NesButtonMask(rawValue: 1 << 4)
  static let down   = NesButtonMask(rawValue: 1 << 5)
  static let left   = NesButtonMask(rawValue: 1 << 6)
  static let right  = NesButtonMask(rawValue: 1 << 7)
  static let a      = NesButtonMask(rawValue: 1 << 8)
  static let turboB = NesButtonMask(rawValue: 1 << 9)
  static let turboA = NesButtonMask(rawValue: 1 << 10)
  static let x      = NesButtonMask(rawValue: 1 << 11)
  static let l      = NesButtonMask(rawValue: 1 << 12)
  static let r      = NesButtonMask(rawValue: 1 << 13)
  static let l2     = NesButtonMask(rawValue: 1 << 14)
  static let r2     = NesButtonMask(rawValue: 1 << 15)

  static let dpadAll: NesButtonMask = [.up, .down, .left, .right]
  static let actionAll: NesButtonMask = [.a, .b, .x, .y, .l, .r, .l2, .r2, .turboA, .turboB]
}

enum RetroSystemKind: String {
  case nes
  case gba
  case gbc
  case gb
  case snes
  case md
  case arcade

  var wordmark: String {
    switch self {
    case .nes: return "POKOBOY · NES"
    case .gba: return "POKOBOY · GBA"
    case .gbc: return "POKOBOY · GBC"
    case .gb: return "POKOBOY · GB"
    case .snes: return "POKOBOY · SNES"
    case .md: return "POKOBOY · MD"
    case .arcade: return "POKOBOY · ARCADE"
    }
  }

  var hasShoulders: Bool {
    return self == .gba || self == .snes
  }

  var selectLabel: String {
    switch self {
    case .arcade: return "COIN"
    case .md: return "MODE"
    default: return "SELECT"
    }
  }
}

enum GamepadLayoutMode: String {
  case unified4
  case auto
  case two
  case six
}

private enum ResolvedDeckKind {
  case twoButton
  case fourDiamond
  case sixArc
}

enum HapticStrength: String {
  case strong
  case light
  case off
}

private struct FaceButtonSpec {
  let center: CGPoint
  let radius: CGFloat
  let label: String
  let mask: NesButtonMask
  let primaryAccent: Bool
}

private struct LayoutAdjustment: Codable {
  var dpadDx: CGFloat = 0
  var dpadDy: CGFloat = 0
  var abDx: CGFloat = 0
  var abDy: CGFloat = 0
  var scale: CGFloat = 1.0
}

private struct ChassisPalette {
  let isDark: Bool
  let bodyTop: UIColor
  let bodyBottom: UIColor
  let bodyEdgeHighlight: UIColor
  let seamDark: UIColor
  let seamLight: UIColor
  let wellTop: UIColor
  let wellBottom: UIColor
  let wellRimLight: UIColor
  let wellInnerShadow: UIColor
  let dpadTop: UIColor
  let dpadBottom: UIColor
  let dpadEdge: UIColor
  let dpadRidgeDark: UIColor
  let dpadRidgeLight: UIColor
  let metaFill: UIColor
  let metaFillPressed: UIColor
  let metaLabel: UIColor
  let utilityFillTop: UIColor
  let utilityFillBottom: UIColor
  let utilityBorder: UIColor
  let utilityInk: UIColor
  let speakerSlot: UIColor
  let speakerHighlight: UIColor
  let accentHighlight: UIColor
  let accentBase: UIColor
  let accentDeep: UIColor
  let secondaryCapHighlight: UIColor
  let secondaryCapBase: UIColor
  let secondaryCapDeep: UIColor

  static func forStyle(_ style: UIUserInterfaceStyle) -> ChassisPalette {
    if style == .dark {
      // Analogue Pocket — Anodized Obsidian Graphite
      return ChassisPalette(
        isDark: true,
        bodyTop: UIColor(red: 0.118, green: 0.125, blue: 0.153, alpha: 1),
        bodyBottom: UIColor(red: 0.078, green: 0.082, blue: 0.102, alpha: 1),
        bodyEdgeHighlight: UIColor(white: 1.0, alpha: 0.09),
        seamDark: UIColor(white: 0.0, alpha: 0.55),
        seamLight: UIColor(white: 1.0, alpha: 0.07),
        wellTop: UIColor(red: 0.052, green: 0.055, blue: 0.070, alpha: 1),
        wellBottom: UIColor(red: 0.092, green: 0.098, blue: 0.122, alpha: 1),
        wellRimLight: UIColor(white: 1.0, alpha: 0.10),
        wellInnerShadow: UIColor(white: 0.0, alpha: 0.65),
        dpadTop: UIColor(red: 0.215, green: 0.224, blue: 0.268, alpha: 1),
        dpadBottom: UIColor(red: 0.135, green: 0.142, blue: 0.172, alpha: 1),
        dpadEdge: UIColor(white: 1.0, alpha: 0.16),
        dpadRidgeDark: UIColor(white: 0.0, alpha: 0.45),
        dpadRidgeLight: UIColor(white: 1.0, alpha: 0.12),
        metaFill: UIColor(red: 0.22, green: 0.23, blue: 0.27, alpha: 1),
        metaFillPressed: UIColor(red: 0.82, green: 0.25, blue: 0.20, alpha: 1),
        metaLabel: UIColor(white: 0.58, alpha: 1),
        utilityFillTop: UIColor(red: 0.165, green: 0.173, blue: 0.210, alpha: 1),
        utilityFillBottom: UIColor(red: 0.125, green: 0.131, blue: 0.160, alpha: 1),
        utilityBorder: UIColor(white: 1.0, alpha: 0.11),
        utilityInk: UIColor(white: 0.84, alpha: 1),
        speakerSlot: UIColor(white: 0.0, alpha: 0.72),
        speakerHighlight: UIColor(white: 1.0, alpha: 0.09),
        accentHighlight: UIColor(red: 0.96, green: 0.39, blue: 0.33, alpha: 1),
        accentBase: UIColor(red: 0.82, green: 0.23, blue: 0.19, alpha: 1),
        accentDeep: UIColor(red: 0.56, green: 0.12, blue: 0.10, alpha: 1),
        secondaryCapHighlight: UIColor(red: 0.34, green: 0.36, blue: 0.43, alpha: 1),
        secondaryCapBase: UIColor(red: 0.21, green: 0.23, blue: 0.28, alpha: 1),
        secondaryCapDeep: UIColor(red: 0.12, green: 0.13, blue: 0.16, alpha: 1)
      )
    } else {
      // Famicom Ceramic — Dieter Rams / Analogue Pocket Warm Stone
      return ChassisPalette(
        isDark: false,
        bodyTop: UIColor(red: 0.937, green: 0.929, blue: 0.902, alpha: 1),
        bodyBottom: UIColor(red: 0.886, green: 0.873, blue: 0.835, alpha: 1),
        bodyEdgeHighlight: UIColor(white: 1.0, alpha: 0.72),
        seamDark: UIColor(red: 0.62, green: 0.60, blue: 0.55, alpha: 0.35),
        seamLight: UIColor(white: 1.0, alpha: 0.75),
        wellTop: UIColor(red: 0.795, green: 0.780, blue: 0.738, alpha: 1),
        wellBottom: UIColor(red: 0.875, green: 0.862, blue: 0.828, alpha: 1),
        wellRimLight: UIColor(white: 1.0, alpha: 0.55),
        wellInnerShadow: UIColor(red: 0.42, green: 0.40, blue: 0.35, alpha: 0.26),
        dpadTop: UIColor(red: 0.220, green: 0.224, blue: 0.252, alpha: 1),
        dpadBottom: UIColor(red: 0.125, green: 0.128, blue: 0.150, alpha: 1),
        dpadEdge: UIColor(white: 1.0, alpha: 0.22),
        dpadRidgeDark: UIColor(white: 0.0, alpha: 0.48),
        dpadRidgeLight: UIColor(white: 1.0, alpha: 0.16),
        metaFill: UIColor(red: 0.45, green: 0.44, blue: 0.42, alpha: 1),
        metaFillPressed: UIColor(red: 0.784, green: 0.216, blue: 0.176, alpha: 1),
        metaLabel: UIColor(red: 0.40, green: 0.39, blue: 0.36, alpha: 1),
        utilityFillTop: UIColor(red: 0.965, green: 0.960, blue: 0.942, alpha: 1),
        utilityFillBottom: UIColor(red: 0.895, green: 0.884, blue: 0.852, alpha: 1),
        utilityBorder: UIColor(red: 0.55, green: 0.53, blue: 0.48, alpha: 0.28),
        utilityInk: UIColor(red: 0.22, green: 0.22, blue: 0.25, alpha: 1),
        speakerSlot: UIColor(red: 0.38, green: 0.37, blue: 0.34, alpha: 0.55),
        speakerHighlight: UIColor(white: 1.0, alpha: 0.52),
        accentHighlight: UIColor(red: 0.93, green: 0.35, blue: 0.29, alpha: 1),
        accentBase: UIColor(red: 0.784, green: 0.216, blue: 0.176, alpha: 1),
        accentDeep: UIColor(red: 0.54, green: 0.11, blue: 0.09, alpha: 1),
        secondaryCapHighlight: UIColor(red: 0.32, green: 0.34, blue: 0.40, alpha: 1),
        secondaryCapBase: UIColor(red: 0.19, green: 0.20, blue: 0.25, alpha: 1),
        secondaryCapDeep: UIColor(red: 0.11, green: 0.12, blue: 0.15, alpha: 1)
      )
    }
  }
}

/// 100% Native UIKit multi-touch Retro Handheld Deck with dynamic system morphing:
/// - NES / GB / GBC: Sculpted Cross D-Pad + 18deg Domed B/A + integrated TB/TA
/// - GBA: Sculpted Cross D-Pad + 18deg Domed B/A + machined L/R shoulder triggers
/// - SNES: Sculpted Cross D-Pad + 4-button Diamond (Y/B/X/A) + machined L/R shoulder triggers
/// - MD (Genesis): Sculpted Cross D-Pad + 6-button curved arc (A/B/C + X/Y/Z) + MODE/START
/// - Arcade (FBNeo): Sculpted 8-way Pad + 6-button arcade deck (1..6) + COIN/START
final class NesGamepadView: UIView {
  var onMaskChanged: ((UInt16) -> Void)?
  var onPauseTapped: (() -> Void)?
  var onQuickSaveTapped: (() -> Void)?
  var onRotateTapped: (() -> Void)?
  var onEditLayoutFinished: (() -> Void)?

  var systemKind: RetroSystemKind = .nes {
    didSet {
      if systemKind != oldValue {
        setNeedsLayout()
        redrawControls()
      }
    }
  }

  var layoutMode: GamepadLayoutMode = .unified4 {
    didSet {
      if layoutMode != oldValue {
        setNeedsLayout()
        redrawControls()
      }
    }
  }

  var showsShoulders: Bool {
    switch resolvedDeckKind {
    case .fourDiamond:
      return true
    case .twoButton:
      return systemKind.hasShoulders
    case .sixArc:
      return false
    }
  }

  private var resolvedDeckKind: ResolvedDeckKind {
    switch layoutMode {
    case .unified4:
      return .fourDiamond
    case .two:
      return .twoButton
    case .six:
      return .sixArc
    case .auto:
      switch systemKind {
      case .nes, .gb, .gbc, .gba: return .twoButton
      case .snes: return .fourDiamond
      case .md, .arcade: return .sixArc
      }
    }
  }

  var hapticStrength: HapticStrength = .strong
  var localeCode: String = "zh-CN" {
    didSet {
      if localeCode != oldValue {
        updateEditOverlayLocale()
        redrawControls()
      }
    }
  }
  private var isChinese: Bool {
    return localeCode.lowercased().hasPrefix("zh")
  }
  var showTurboButtons: Bool = true {
    didSet { redrawControls() }
  }
  var isEditLayoutMode: Bool = false {
    didSet {
      updateEditOverlayVisibility()
      redrawControls()
    }
  }
  var lensFrameInSelf: CGRect = .zero {
    didSet {
      if lensFrameInSelf != oldValue {
        setNeedsLayout()
      }
    }
  }
  var externalVisualMask: UInt16 = 0 {
    didSet {
      if externalVisualMask != oldValue {
        redrawControls()
      }
    }
  }

  // Geometry computed in layoutSubviews
  private var isLandscape: Bool { bounds.width > bounds.height }
  private var dpadCenter: CGPoint = .zero
  private var dpadRadius: CGFloat = 62
  private var abCenter: CGPoint = .zero
  private var abButtonRadius: CGFloat = 30
  private var faceButtons: [FaceButtonSpec] = []
  private var turboBCenter: CGPoint = .zero
  private var turboACenter: CGPoint = .zero
  private var turboSize: CGSize = CGSize(width: 34, height: 15)
  private var shoulderLRect: CGRect = .zero
  private var shoulderRRect: CGRect = .zero
  private var selectCenter: CGPoint = .zero
  private var startCenter: CGPoint = .zero
  private var metaSize: CGSize = CGSize(width: 48, height: 14)
  private var pauseRect: CGRect = .zero
  private var quickSaveRect: CGRect = .zero
  private var rotateRect: CGRect = .zero

  // Active multi-touch tracking (zero React involvement!)
  private var dpadTouch: UITouch?
  private var lastDpadDirections: NesButtonMask = []
  private var otherTouchMasks: [ObjectIdentifier: NesButtonMask] = [:]
  private var currentTouchMask: NesButtonMask = []

  // Edit layout drag tracking
  private var draggingCluster: String?
  private var dragLastPoint: CGPoint = .zero
  private var portraitAdj = LayoutAdjustment()
  private var landscapeAdj = LayoutAdjustment()

  // GPU-composited crisp Retina overlay layer
  private let renderLayer = CALayer()

  // Edit overlay bar
  private let editBanner = UIView()
  private let editTitleLabel = UILabel()
  private let editResetBtn = UIButton(type: .system)
  private let editSmallerBtn = UIButton(type: .system)
  private let editLargerBtn = UIButton(type: .system)
  private let editDoneBtn = UIButton(type: .system)

  // Pre-warmed Native Haptics
  private var hapticEngine: CHHapticEngine?
  private let rigidImpact = UIImpactFeedbackGenerator(style: .rigid)
  private let lightImpact = UIImpactFeedbackGenerator(style: .light)

  override init(frame: CGRect) {
    super.init(frame: frame)
    commonInit()
  }

  required init?(coder: NSCoder) {
    super.init(coder: coder)
    commonInit()
  }

  private func commonInit() {
    backgroundColor = .clear
    isOpaque = false
    isMultipleTouchEnabled = true
    isExclusiveTouch = false
    renderLayer.contentsScale = UIScreen.main.scale
    layer.addSublayer(renderLayer)
    loadAdjustments()
    setupHaptics()
    setupEditOverlay()
    if #available(iOS 17.0, *) {
      registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (self: NesGamepadView, _) in
        self.redrawControls()
      }
    }
  }

  override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
    super.traitCollectionDidChange(previousTraitCollection)
    if previousTraitCollection?.userInterfaceStyle != traitCollection.userInterfaceStyle {
      redrawControls()
    }
  }

  private func setupHaptics() {
    rigidImpact.prepare()
    lightImpact.prepare()
    guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else { return }
    do {
      let engine = try CHHapticEngine()
      engine.isAutoShutdownEnabled = true
      engine.resetHandler = { [weak self] in
        try? self?.hapticEngine?.start()
      }
      try engine.start()
      hapticEngine = engine
    } catch {
      hapticEngine = nil
    }
  }

  private func triggerHaptic(isActionButton: Bool) {
    guard hapticStrength != .off else { return }
    let strong = (hapticStrength == .strong)
    if let engine = hapticEngine, CHHapticEngine.capabilitiesForHardware().supportsHaptics {
      let intensity: Float = isActionButton ? (strong ? 0.68 : 0.34) : (strong ? 0.38 : 0.20)
      let sharpness: Float = isActionButton ? 0.72 : 0.92
      let event = CHHapticEvent(
        eventType: .hapticTransient,
        parameters: [
          CHHapticEventParameter(parameterID: .hapticIntensity, value: intensity),
          CHHapticEventParameter(parameterID: .hapticSharpness, value: sharpness),
        ],
        relativeTime: 0
      )
      do {
        try engine.start()
        let pattern = try CHHapticPattern(events: [event], parameters: [])
        let player = try engine.makePlayer(with: pattern)
        try player.start(atTime: CHHapticTimeImmediate)
        return
      } catch {}
    }
    if isActionButton && strong {
      rigidImpact.impactOccurred(intensity: 0.8)
      rigidImpact.prepare()
    } else {
      lightImpact.impactOccurred(intensity: strong ? 0.7 : 0.45)
      lightImpact.prepare()
    }
  }

  // MARK: - Edit Layout Overlay

  private func setupEditOverlay() {
    editBanner.backgroundColor = UIColor(red: 0.11, green: 0.11, blue: 0.14, alpha: 0.94)
    editBanner.layer.cornerRadius = 14
    editBanner.layer.borderWidth = 1
    editBanner.layer.borderColor = UIColor(white: 1.0, alpha: 0.16).cgColor
    editBanner.isHidden = true
    addSubview(editBanner)

    let stack = UIStackView()
    stack.axis = .horizontal
    stack.spacing = 8
    stack.alignment = .center
    stack.translatesAutoresizingMaskIntoConstraints = false
    editBanner.addSubview(stack)

    editTitleLabel.font = .systemFont(ofSize: 12, weight: .semibold)
    editTitleLabel.textColor = UIColor(white: 0.92, alpha: 1)

    configureEditPill(editSmallerBtn, title: "A-", bg: UIColor(white: 1, alpha: 0.14))
    configureEditPill(editLargerBtn, title: "A+", bg: UIColor(white: 1, alpha: 0.14))
    configureEditPill(editResetBtn, title: "重置", bg: UIColor(white: 1, alpha: 0.14))
    configureEditPill(editDoneBtn, title: "完成", bg: UIColor(red: 0.784, green: 0.216, blue: 0.176, alpha: 1))
    updateEditOverlayLocale()

    editSmallerBtn.addTarget(self, action: #selector(handleScaleDown), for: .touchUpInside)
    editLargerBtn.addTarget(self, action: #selector(handleScaleUp), for: .touchUpInside)
    editResetBtn.addTarget(self, action: #selector(handleResetLayout), for: .touchUpInside)
    editDoneBtn.addTarget(self, action: #selector(handleDoneEdit), for: .touchUpInside)

    [editTitleLabel, editSmallerBtn, editLargerBtn, editResetBtn, editDoneBtn].forEach { stack.addArrangedSubview($0) }
    NSLayoutConstraint.activate([
      stack.leadingAnchor.constraint(equalTo: editBanner.leadingAnchor, constant: 12),
      stack.trailingAnchor.constraint(equalTo: editBanner.trailingAnchor, constant: -12),
      stack.topAnchor.constraint(equalTo: editBanner.topAnchor, constant: 8),
      stack.bottomAnchor.constraint(equalTo: editBanner.bottomAnchor, constant: -8),
    ])
  }

  private func updateEditOverlayLocale() {
    editTitleLabel.text = isChinese ? "拖动键位" : "Drag Pad"
    editResetBtn.setTitle(isChinese ? "重置" : "Reset", for: .normal)
    editDoneBtn.setTitle(isChinese ? "完成" : "Done", for: .normal)
  }

  private func configureEditPill(_ btn: UIButton, title: String, bg: UIColor) {
    btn.setTitle(title, for: .normal)
    btn.setTitleColor(.white, for: .normal)
    btn.titleLabel?.font = .systemFont(ofSize: 12, weight: .semibold)
    btn.backgroundColor = bg
    btn.layer.cornerRadius = 8
    btn.contentEdgeInsets = UIEdgeInsets(top: 6, left: 10, bottom: 6, right: 10)
  }

  private func updateEditOverlayVisibility() {
    editBanner.isHidden = !isEditLayoutMode
    if isEditLayoutMode {
      resetAllTouches()
    }
  }

  @objc private func handleScaleDown() {
    mutateCurrentAdjustment { $0.scale = max(0.82, $0.scale - 0.07) }
  }

  @objc private func handleScaleUp() {
    mutateCurrentAdjustment { $0.scale = min(1.22, $0.scale + 0.07) }
  }

  @objc private func handleResetLayout() {
    mutateCurrentAdjustment { $0 = LayoutAdjustment() }
  }

  @objc private func handleDoneEdit() {
    isEditLayoutMode = false
    onEditLayoutFinished?()
  }

  private func currentAdjustment() -> LayoutAdjustment {
    return isLandscape ? landscapeAdj : portraitAdj
  }

  private func mutateCurrentAdjustment(_ block: (inout LayoutAdjustment) -> Void) {
    if isLandscape {
      block(&landscapeAdj)
    } else {
      block(&portraitAdj)
    }
    saveAdjustments()
    setNeedsLayout()
    redrawControls()
  }

  private func loadAdjustments() {
    let ud = UserDefaults.standard
    if let pData = ud.data(forKey: "nes_layout_portrait_v2"),
       let p = try? JSONDecoder().decode(LayoutAdjustment.self, from: pData) {
      portraitAdj = p
    }
    if let lData = ud.data(forKey: "nes_layout_landscape_v2"),
       let l = try? JSONDecoder().decode(LayoutAdjustment.self, from: lData) {
      landscapeAdj = l
    }
  }

  private func saveAdjustments() {
    let ud = UserDefaults.standard
    if let pData = try? JSONEncoder().encode(portraitAdj) {
      ud.set(pData, forKey: "nes_layout_portrait_v2")
    }
    if let lData = try? JSONEncoder().encode(landscapeAdj) {
      ud.set(lData, forKey: "nes_layout_landscape_v2")
    }
  }

  // MARK: - Dynamic Multi-System Layout Geometry

  private var usesTwoButtonStadium: Bool {
    return resolvedDeckKind == .twoButton
  }

  private var shoulderLMask: NesButtonMask {
    switch systemKind {
    case .nes, .gb, .gbc: return .turboB
    default: return .l
    }
  }

  private var shoulderRMask: NesButtonMask {
    switch systemKind {
    case .nes, .gb, .gbc: return .turboA
    default: return .r
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let w = bounds.width
    let h = bounds.height
    guard w > 1, h > 1 else { return }

    let insets = safeAreaInsets
    let adj = currentAdjustment()
    let scale = adj.scale

    shoulderLRect = .zero
    shoulderRRect = .zero

    if isLandscape {
      let lensLeft = lensFrameInSelf.width > 1 ? lensFrameInSelf.minX : w * 0.21
      let lensRight = lensFrameInSelf.width > 1 ? lensFrameInSelf.maxX : w * 0.79

      let leftSafe = max(insets.left, 16)
      let rightSafe = max(insets.right, 16)
      let leftGripW = max(92, lensLeft - leftSafe - 10)
      let rightGripW = max(92, (w - rightSafe) - lensRight - 10)

      dpadRadius = min(54, max(42, (leftGripW - 14) * 0.44)) * scale
      abButtonRadius = min(25, max(19, (rightGripW - 16) * (usesTwoButtonStadium ? 0.195 : 0.175))) * scale

      let baseDpadX = leftSafe + leftGripW * 0.5
      let baseDpadY = h * (showsShoulders ? 0.58 : 0.54)
      dpadCenter = CGPoint(
        x: clamp(baseDpadX + adj.dpadDx, min: leftSafe + dpadRadius + 8, max: lensLeft - dpadRadius - 12),
        y: clamp(baseDpadY + adj.dpadDy, min: 86, max: h - max(insets.bottom, 12) - dpadRadius - 32)
      )

      let baseAbX = lensRight + 10 + rightGripW * 0.5
      let baseAbY = h * (showsShoulders ? 0.58 : 0.54)
      abCenter = CGPoint(
        x: clamp(baseAbX + adj.abDx, min: lensRight + abButtonRadius * 2.1 + 10, max: w - rightSafe - abButtonRadius * 2.1),
        y: clamp(baseAbY + adj.abDy, min: 86, max: h - max(insets.bottom, 12) - abButtonRadius - 36)
      )

      let topY = max(insets.top, 12) + 4
      quickSaveRect = CGRect(x: leftSafe + max(0, (leftGripW - 76) * 0.5), y: topY, width: 76, height: 28)
      pauseRect = CGRect(x: lensRight + 10 + max(0, (rightGripW - 76) * 0.5), y: topY, width: 76, height: 28)
      rotateRect = .zero

      if showsShoulders {
        let shW = min(84, leftGripW - 12)
        let shY = topY + 36
        shoulderLRect = CGRect(x: leftSafe + (leftGripW - shW) * 0.5, y: shY, width: shW, height: 26)
        shoulderRRect = CGRect(x: lensRight + 10 + (rightGripW - shW) * 0.5, y: shY, width: shW, height: 26)
      }

      let metaY = h - max(insets.bottom, 12) - 26
      metaSize = CGSize(width: 44, height: 13)
      selectCenter = CGPoint(x: dpadCenter.x, y: metaY)
      startCenter = CGPoint(x: abCenter.x, y: metaY)
    } else {
      let lensBottom = lensFrameInSelf.height > 1 ? lensFrameInSelf.maxY : (max(insets.top, 44) + 310)
      let deckMarginX: CGFloat = 18

      let barY = lensBottom + 12
      let barH: CGFloat = 30
      pauseRect = CGRect(x: deckMarginX, y: barY, width: 76, height: barH)
      quickSaveRect = CGRect(x: w - deckMarginX - 76, y: barY, width: 76, height: barH)
      rotateRect = CGRect(x: quickSaveRect.minX - 40, y: barY, width: 32, height: barH)

      var controlsTop = barY + barH + 18
      if showsShoulders {
        let shY = barY + barH + 18
        let shW = min(92, w * 0.25)
        let shH: CGFloat = 28
        shoulderLRect = CGRect(x: deckMarginX, y: shY, width: shW, height: shH)
        shoulderRRect = CGRect(x: w - deckMarginX - shW, y: shY, width: shW, height: shH)
        controlsTop = shY + shH + 12
      }

      let bottomSafe = max(insets.bottom, 22)
      let metaY = h - bottomSafe - 58
      let controlsBandCenter = controlsTop + (metaY - controlsTop) * 0.48

      dpadRadius = min(63, max(52, w * 0.155)) * scale
      abButtonRadius = min(usesTwoButtonStadium ? 30 : 25, max(22, w * (usesTwoButtonStadium ? 0.076 : 0.062))) * scale

      let baseDpadX = max(dpadRadius + 22, w * 0.255)
      let baseAbX = min(w - abButtonRadius * (usesTwoButtonStadium ? 2.45 : 2.95) - 16, w * 0.745)

      dpadCenter = CGPoint(
        x: clamp(baseDpadX + adj.dpadDx, min: dpadRadius + 14, max: w * 0.44),
        y: clamp(controlsBandCenter + adj.dpadDy, min: controlsTop + dpadRadius + 6, max: metaY - dpadRadius - 16)
      )
      abCenter = CGPoint(
        x: clamp(baseAbX + adj.abDx, min: w * 0.56, max: w - abButtonRadius * 2.25 - 12),
        y: clamp(controlsBandCenter + adj.abDy, min: controlsTop + abButtonRadius + 24, max: metaY - abButtonRadius - 20)
      )

      metaSize = CGSize(width: 50, height: 14)
      selectCenter = CGPoint(x: w * 0.5 - 38, y: metaY)
      startCenter = CGPoint(x: w * 0.5 + 38, y: metaY)
    }

    buildFaceButtonsLayout()

    let bannerW: CGFloat = min(w - 24, 336)
    editBanner.frame = CGRect(x: (w - bannerW) * 0.5, y: max(insets.top, 12) + 8, width: bannerW, height: 44)

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    renderLayer.frame = bounds
    CATransaction.commit()
    redrawControls()
  }

  private func buildFaceButtonsLayout() {
    faceButtons.removeAll()
    let r = abButtonRadius

    switch resolvedDeckKind {
    case .twoButton:
      let tiltRad: CGFloat = -18.0 * .pi / 180.0
      let sep = r * 1.32
      let bC = CGPoint(x: abCenter.x - cos(tiltRad) * sep, y: abCenter.y - sin(tiltRad) * sep)
      let aC = CGPoint(x: abCenter.x + cos(tiltRad) * sep, y: abCenter.y + sin(tiltRad) * sep)
      faceButtons = [
        FaceButtonSpec(center: bC, radius: r, label: "B", mask: .b, primaryAccent: true),
        FaceButtonSpec(center: aC, radius: r, label: "A", mask: .a, primaryAccent: true),
      ]
      let normalX = sin(tiltRad)
      let normalY = -cos(tiltRad)
      let turboDist = r * 1.62 + 12
      turboSize = CGSize(width: max(30, r * 1.1), height: 14)
      turboBCenter = CGPoint(x: bC.x + normalX * turboDist, y: bC.y + normalY * turboDist)
      turboACenter = CGPoint(x: aC.x + normalX * turboDist, y: aC.y + normalY * turboDist)

    case .fourDiamond:
      // Unified 4-button modern diamond: X (top), Y (left), A (right), B (bottom)
      // On 2-button systems (NES/GB/GBC/GBA), X/Y act as hardware Turbo A / Turbo B!
      let d = r * 1.68
      let isTwoBtnNative = (systemKind == .nes || systemKind == .gb || systemKind == .gbc || systemKind == .gba)
      let xMask: NesButtonMask = isTwoBtnNative ? .turboA : .x
      let yMask: NesButtonMask = isTwoBtnNative ? .turboB : .y
      faceButtons = [
        FaceButtonSpec(center: CGPoint(x: abCenter.x, y: abCenter.y - d), radius: r, label: "X", mask: xMask, primaryAccent: false),
        FaceButtonSpec(center: CGPoint(x: abCenter.x - d, y: abCenter.y), radius: r, label: "Y", mask: yMask, primaryAccent: false),
        FaceButtonSpec(center: CGPoint(x: abCenter.x + d, y: abCenter.y), radius: r, label: "A", mask: .a, primaryAccent: true),
        FaceButtonSpec(center: CGPoint(x: abCenter.x, y: abCenter.y + d), radius: r, label: "B", mask: .b, primaryAccent: true),
      ]

    case .sixArc:
      if systemKind == .md {
        let br = r * 0.92
        let sr = r * 0.74
        let dx = br * 2.12
        let mainY = abCenter.y + br * 0.78
        let upperY = abCenter.y - br * 1.18
        faceButtons = [
          FaceButtonSpec(center: CGPoint(x: abCenter.x - dx, y: upperY + 8), radius: sr, label: "X", mask: .l, primaryAccent: false),
          FaceButtonSpec(center: CGPoint(x: abCenter.x,      y: upperY),     radius: sr, label: "Y", mask: .x, primaryAccent: false),
          FaceButtonSpec(center: CGPoint(x: abCenter.x + dx, y: upperY - 6), radius: sr, label: "Z", mask: .r, primaryAccent: false),
          FaceButtonSpec(center: CGPoint(x: abCenter.x - dx, y: mainY + 8),  radius: br, label: "A", mask: .y, primaryAccent: true),
          FaceButtonSpec(center: CGPoint(x: abCenter.x,      y: mainY),      radius: br, label: "B", mask: .b, primaryAccent: true),
          FaceButtonSpec(center: CGPoint(x: abCenter.x + dx, y: mainY - 6),  radius: br, label: "C", mask: .a, primaryAccent: true),
        ]
      } else {
        let br = r * 0.90
        let dx = br * 2.12
        let mainY = abCenter.y + br * 0.88
        let upperY = abCenter.y - br * 1.05
        faceButtons = [
          FaceButtonSpec(center: CGPoint(x: abCenter.x - dx, y: upperY + 6), radius: br * 0.86, label: "4", mask: .x, primaryAccent: false),
          FaceButtonSpec(center: CGPoint(x: abCenter.x,      y: upperY),     radius: br * 0.86, label: "5", mask: .l, primaryAccent: false),
          FaceButtonSpec(center: CGPoint(x: abCenter.x + dx, y: upperY - 4), radius: br * 0.86, label: "6", mask: .r, primaryAccent: false),
          FaceButtonSpec(center: CGPoint(x: abCenter.x - dx, y: mainY + 6),  radius: br, label: "1", mask: .b, primaryAccent: true),
          FaceButtonSpec(center: CGPoint(x: abCenter.x,      y: mainY),      radius: br, label: "2", mask: .a, primaryAccent: true),
          FaceButtonSpec(center: CGPoint(x: abCenter.x + dx, y: mainY - 4),  radius: br, label: "3", mask: .y, primaryAccent: true),
        ]
      }
    }
  }

  override func setNeedsDisplay() {
    super.setNeedsDisplay()
    redrawControls()
  }

  private func clamp(_ v: CGFloat, min minVal: CGFloat, max maxVal: CGFloat) -> CGFloat {
    if minVal > maxVal { return minVal }
    return Swift.max(minVal, Swift.min(maxVal, v))
  }

  // MARK: - Native Multi-Touch Engine (Zero JS Bridge!)

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
    if isEditLayoutMode {
      guard let t = touches.first else { return }
      let p = t.location(in: self)
      if hypot(p.x - dpadCenter.x, p.y - dpadCenter.y) <= dpadRadius + 28 {
        draggingCluster = "dpad"
        dragLastPoint = p
      } else if hypot(p.x - abCenter.x, p.y - abCenter.y) <= abButtonRadius * 3.4 {
        draggingCluster = "ab"
        dragLastPoint = p
      }
      return
    }

    for touch in touches {
      let p = touch.location(in: self)
      if pauseRect.insetBy(dx: -8, dy: -10).contains(p) {
        triggerHaptic(isActionButton: false)
        resetAllTouches()
        onPauseTapped?()
        return
      }
      if quickSaveRect.insetBy(dx: -8, dy: -10).contains(p) {
        triggerHaptic(isActionButton: false)
        onQuickSaveTapped?()
        continue
      }
      if !rotateRect.isEmpty && rotateRect.insetBy(dx: -8, dy: -10).contains(p) {
        triggerHaptic(isActionButton: false)
        resetAllTouches()
        onRotateTapped?()
        return
      }

      let directBtnMask = computeButtonMask(at: p)
      if directBtnMask.isEmpty && dpadTouch == nil && hypot(p.x - dpadCenter.x, p.y - dpadCenter.y) <= dpadRadius + 40 {
        dpadTouch = touch
        lastDpadDirections = computeDpadDirections(at: p, previous: lastDpadDirections)
        continue
      }

      otherTouchMasks[ObjectIdentifier(touch)] = directBtnMask
    }
    commitTouchMask()
  }

  override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) {
    if isEditLayoutMode {
      guard let t = touches.first, let cluster = draggingCluster else { return }
      let p = t.location(in: self)
      let dx = p.x - dragLastPoint.x
      let dy = p.y - dragLastPoint.y
      dragLastPoint = p
      mutateCurrentAdjustment { adj in
        if cluster == "dpad" {
          adj.dpadDx += dx
          adj.dpadDy += dy
        } else {
          adj.abDx += dx
          adj.abDy += dy
        }
      }
      return
    }

    for touch in touches {
      let p = touch.location(in: self)
      if touch === dpadTouch {
        let dpadDist = hypot(p.x - dpadCenter.x, p.y - dpadCenter.y)
        let crossBtn: NesButtonMask = dpadDist > dpadRadius * 2.2 ? computeButtonMask(at: p) : []
        if !crossBtn.isEmpty {
          dpadTouch = nil
          lastDpadDirections = []
          otherTouchMasks[ObjectIdentifier(touch)] = crossBtn
        } else {
          lastDpadDirections = computeDpadDirections(at: p, previous: lastDpadDirections)
        }
      } else {
        let tid = ObjectIdentifier(touch)
        let prevMask = otherTouchMasks[tid] ?? []
        let btnMask = computeButtonMask(at: p)
        // Allow sliding thumb from outside straight onto the D-pad without lifting
        if btnMask.isEmpty && dpadTouch == nil && prevMask.isEmpty && hypot(p.x - dpadCenter.x, p.y - dpadCenter.y) <= dpadRadius + 34 {
          otherTouchMasks.removeValue(forKey: tid)
          dpadTouch = touch
          lastDpadDirections = computeDpadDirections(at: p, previous: lastDpadDirections)
        } else {
          otherTouchMasks[tid] = btnMask
        }
      }
    }
    commitTouchMask()
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
    if isEditLayoutMode {
      draggingCluster = nil
      return
    }
    for touch in touches {
      if touch === dpadTouch {
        dpadTouch = nil
        lastDpadDirections = []
      } else {
        otherTouchMasks.removeValue(forKey: ObjectIdentifier(touch))
      }
    }
    commitTouchMask()
  }

  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) {
    touchesEnded(touches, with: event)
  }

  func resetAllTouches() {
    dpadTouch = nil
    lastDpadDirections = []
    otherTouchMasks.removeAll()
    commitTouchMask()
  }

  private func computeDpadDirections(at p: CGPoint, previous: NesButtonMask) -> NesButtonMask {
    let dx = p.x - dpadCenter.x
    let dy = p.y - dpadCenter.y
    if hypot(dx, dy) < dpadRadius * 0.10 {
      return []
    }

    var deg = atan2(dy, dx) * 180.0 / .pi
    if deg < 0 { deg += 360.0 }

    let wasDiagonal = (previous.contains(.up) || previous.contains(.down)) &&
                      (previous.contains(.left) || previous.contains(.right))
    let diagHalf: CGFloat = wasDiagonal ? 22.0 : 16.0
    let cardinalLimit: CGFloat = 45.0 - diagHalf

    if deg <= cardinalLimit || deg >= 360.0 - cardinalLimit {
      return [.right]
    } else if deg < 90.0 - cardinalLimit {
      return [.right, .down]
    } else if deg <= 90.0 + cardinalLimit {
      return [.down]
    } else if deg < 180.0 - cardinalLimit {
      return [.down, .left]
    } else if deg <= 180.0 + cardinalLimit {
      return [.left]
    } else if deg < 270.0 - cardinalLimit {
      return [.left, .up]
    } else if deg <= 270.0 + cardinalLimit {
      return [.up]
    } else {
      return [.up, .right]
    }
  }

  private func computeButtonMask(at p: CGPoint) -> NesButtonMask {
    var mask: NesButtonMask = []

    // Generous overlapping hit zones so sliding onto buttons or rolling thumb B->A never drops input
    let hitScale: CGFloat
    switch resolvedDeckKind {
    case .twoButton:   hitScale = 1.48
    case .fourDiamond: hitScale = 1.50
    case .sixArc:      hitScale = 1.32
    }
    for btn in faceButtons {
      if hypot(p.x - btn.center.x, p.y - btn.center.y) <= btn.radius * hitScale {
        mask.insert(btn.mask)
      }
    }
    if usesTwoButtonStadium && hypot(p.x - abCenter.x, p.y - abCenter.y) <= abButtonRadius * 0.85 {
      mask.insert(.b)
      mask.insert(.a)
    }

    if usesTwoButtonStadium && showTurboButtons {
      if hypot(p.x - turboBCenter.x, p.y - turboBCenter.y) <= 28 { mask.insert(.turboB) }
      if hypot(p.x - turboACenter.x, p.y - turboACenter.y) <= 28 { mask.insert(.turboA) }
    }

    if !shoulderLRect.isEmpty && shoulderLRect.insetBy(dx: -18, dy: -18).contains(p) {
      mask.insert(shoulderLMask)
    }
    if !shoulderRRect.isEmpty && shoulderRRect.insetBy(dx: -18, dy: -18).contains(p) {
      mask.insert(shoulderRMask)
    }

    if hypot(p.x - selectCenter.x, p.y - selectCenter.y) <= 36 { mask.insert(.select) }
    if hypot(p.x - startCenter.x, p.y - startCenter.y) <= 36 { mask.insert(.start) }
    return mask
  }

  private func commitTouchMask() {
    var next: NesButtonMask = lastDpadDirections
    for (_, m) in otherTouchMasks {
      next.formUnion(m)
    }
    let prev = currentTouchMask
    if next == prev { return }
    currentTouchMask = next

    // Write atomic mask to C++ core FIRST for minimum latency
    NesCoreBridge.setTouchPadMask(next.rawValue)
    onMaskChanged?(next.rawValue)

    let prevDir = prev.intersection(.dpadAll)
    let nextDir = next.intersection(.dpadAll)
    if nextDir != prevDir && !nextDir.isEmpty {
      triggerHaptic(isActionButton: false)
    }
    let newlyPressedActions = next.subtracting(prev).intersection(NesButtonMask.actionAll.union([.start, .select]))
    if !newlyPressedActions.isEmpty {
      let isAction = !newlyPressedActions.intersection(.actionAll).isEmpty
      triggerHaptic(isActionButton: isAction)
    }

    redrawControls()
  }

  // MARK: - Industrial Handheld CoreGraphics Craft (GPU-composited Retina CALayer)

  func redrawControls() {
    let w = bounds.width
    let h = bounds.height
    guard w > 1, h > 1 else { return }

    let palette = ChassisPalette.forStyle(traitCollection.userInterfaceStyle)
    let fmt = UIGraphicsImageRendererFormat()
    fmt.scale = UIScreen.main.scale
    fmt.opaque = false
    let renderer = UIGraphicsImageRenderer(size: bounds.size, format: fmt)
    let img = renderer.image { rCtx in
      self.renderHardwareDeck(rCtx.cgContext, palette: palette)
    }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    renderLayer.frame = bounds
    renderLayer.contents = img.cgImage
    CATransaction.commit()
  }

  private func renderHardwareDeck(_ ctx: CGContext, palette: ChassisPalette) {
    let visual = NesButtonMask(rawValue: currentTouchMask.rawValue | externalVisualMask)

    // 1. Subtle physical mold seam separating lens area from control deck in Portrait
    if !isLandscape && lensFrameInSelf.height > 1 {
      let seamY = pauseRect.maxY + 10
      ctx.saveGState()
      ctx.setStrokeColor(palette.seamDark.cgColor)
      ctx.setLineWidth(1.0)
      ctx.move(to: CGPoint(x: 18, y: seamY))
      ctx.addLine(to: CGPoint(x: bounds.width - 18, y: seamY))
      ctx.strokePath()
      ctx.setStrokeColor(palette.seamLight.cgColor)
      ctx.move(to: CGPoint(x: 18, y: seamY + 1.0))
      ctx.addLine(to: CGPoint(x: bounds.width - 18, y: seamY + 1.0))
      ctx.strokePath()
      ctx.restoreGState()
    }

    // 2. Machined Utility Shoulder Pills (Pause, Rotate, Quick Save)
    drawUtilityButton(ctx, rect: pauseRect, title: isChinese ? "暂停" : "Pause", icon: "pause.fill", palette: palette)
    drawUtilityButton(ctx, rect: quickSaveRect, title: isChinese ? "存档" : "Save", icon: "bolt.fill", palette: palette)
    if !rotateRect.isEmpty {
      drawUtilityButton(ctx, rect: rotateRect, title: "", icon: "rotate.right", palette: palette)
    }

    // 3. Machined Shoulder Triggers (Unified 4-Button / GBA / SNES L & R)
    if !shoulderLRect.isEmpty {
      drawShoulderTrigger(ctx, rect: shoulderLRect, label: "L", isLeft: true, pressed: visual.contains(shoulderLMask), palette: palette)
    }
    if !shoulderRRect.isEmpty {
      drawShoulderTrigger(ctx, rect: shoulderRRect, label: "R", isLeft: false, pressed: visual.contains(shoulderRMask), palette: palette)
    }

    // 4. Sculpted 3D Cross D-Pad inside milled circular dish
    drawSculptedDPad(ctx, visual: visual, palette: palette)

    // 5. Dynamic Sculpted Action Deck (2-btn stadium / 4-btn SNES diamond / 6-btn MD & Arcade arc)
    drawSculptedActionDeck(ctx, visual: visual, palette: palette)

    // 6. Classic -22° Angled Rubber SELECT (or COIN/MODE) & START Lozenges
    drawAngledMetaButton(ctx, center: selectCenter, label: systemKind.selectLabel, pressed: visual.contains(.select), palette: palette)
    drawAngledMetaButton(ctx, center: startCenter, label: "START", pressed: visual.contains(.start), palette: palette)

    // 7. Signature Machined Speaker Grille
    drawSpeakerGrille(ctx, palette: palette)

    // 8. Edit mode dashed alignment rings
    if isEditLayoutMode {
      ctx.saveGState()
      ctx.setStrokeColor(UIColor(red: 0.23, green: 0.51, blue: 0.96, alpha: 0.92).cgColor)
      ctx.setLineWidth(1.5)
      ctx.setLineDash(phase: 0, lengths: [6, 4])
      ctx.addEllipse(in: CGRect(x: dpadCenter.x - dpadRadius - 14, y: dpadCenter.y - dpadRadius - 14,
                                width: (dpadRadius + 14) * 2, height: (dpadRadius + 14) * 2))
      let rx = abButtonRadius * (usesTwoButtonStadium ? 2.55 : 3.2)
      let ry = abButtonRadius * (usesTwoButtonStadium ? 2.0 : 2.8)
      ctx.addEllipse(in: CGRect(x: abCenter.x - rx, y: abCenter.y - ry, width: rx * 2, height: ry * 2))
      ctx.strokePath()
      ctx.restoreGState()
    }
  }

  private func drawLinearGradient(_ ctx: CGContext, path: UIBezierPath, top: UIColor, bottom: UIColor, rect: CGRect) {
    ctx.saveGState()
    path.addClip()
    let cs = CGColorSpaceCreateDeviceRGB()
    if let grad = CGGradient(colorsSpace: cs, colors: [top.cgColor, bottom.cgColor] as CFArray, locations: [0, 1]) {
      ctx.drawLinearGradient(grad, start: CGPoint(x: rect.midX, y: rect.minY), end: CGPoint(x: rect.midX, y: rect.maxY), options: [])
    }
    ctx.restoreGState()
  }

  private func drawShoulderTrigger(_ ctx: CGContext, rect: CGRect, label: String, isLeft: Bool, pressed: Bool, palette: ChassisPalette) {
    // Milled recess socket
    let wellRect = rect.insetBy(dx: -2, dy: -2)
    let corners: UIRectCorner = isLeft ? [.topLeft, .bottomRight, .topRight, .bottomLeft] : [.topRight, .bottomLeft, .topLeft, .bottomRight]
    let wellPath = UIBezierPath(roundedRect: wellRect, byRoundingCorners: corners, cornerRadii: CGSize(width: 10, height: 10))
    palette.wellTop.setFill()
    wellPath.fill()

    // Chamfered aluminum/ceramic shoulder bumper
    let capRect = pressed ? rect.offsetBy(dx: 0, dy: 1.0) : rect
    let path = UIBezierPath(roundedRect: capRect, cornerRadius: 9)
    ctx.saveGState()
    if !pressed {
      ctx.setShadow(offset: CGSize(width: 0, height: 2), blur: 4, color: UIColor(white: 0, alpha: palette.isDark ? 0.55 : 0.22).cgColor)
    }
    (pressed ? palette.accentBase : palette.dpadBottom).setFill()
    path.fill()
    ctx.restoreGState()

    if pressed {
      drawLinearGradient(ctx, path: path, top: palette.accentHighlight, bottom: palette.accentBase, rect: capRect)
    } else {
      drawLinearGradient(ctx, path: path, top: palette.secondaryCapHighlight, bottom: palette.secondaryCapDeep, rect: capRect)
    }
    UIColor(white: 1.0, alpha: pressed ? 0.45 : 0.18).setStroke()
    path.lineWidth = 1.0
    path.stroke()

    let attr: [NSAttributedString.Key: Any] = [
      .font: UIFont.systemFont(ofSize: 12, weight: .bold),
      .foregroundColor: UIColor(white: 0.96, alpha: 1),
      .kern: 1.0,
    ]
    let text = NSAttributedString(string: label, attributes: attr)
    let sz = text.size()
    text.draw(at: CGPoint(x: capRect.midX - sz.width * 0.5, y: capRect.midY - sz.height * 0.5))
  }

  private func drawUtilityButton(_ ctx: CGContext, rect: CGRect, title: String, icon: String, palette: ChassisPalette) {
    let radius = rect.height * 0.5
    let path = UIBezierPath(roundedRect: rect, cornerRadius: radius)

    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: 1.5), blur: 3, color: UIColor(white: 0, alpha: palette.isDark ? 0.45 : 0.14).cgColor)
    palette.utilityFillBottom.setFill()
    path.fill()
    ctx.restoreGState()

    drawLinearGradient(ctx, path: path, top: palette.utilityFillTop, bottom: palette.utilityFillBottom, rect: rect)
    palette.utilityBorder.setStroke()
    path.lineWidth = 1.0
    path.stroke()

    let symbol = UIImage(systemName: icon, withConfiguration: UIImage.SymbolConfiguration(pointSize: 11, weight: .semibold))?
      .withTintColor(palette.utilityInk, renderingMode: .alwaysOriginal)

    if title.isEmpty {
      if let sym = symbol {
        sym.draw(at: CGPoint(x: rect.midX - sym.size.width * 0.5, y: rect.midY - sym.size.height * 0.5))
      }
      return
    }

    let attr: [NSAttributedString.Key: Any] = [
      .font: UIFont.systemFont(ofSize: 12, weight: .semibold),
      .foregroundColor: palette.utilityInk,
    ]
    let text = NSAttributedString(string: title, attributes: attr)
    let sz = text.size()
    if let sym = symbol {
      let totalW = sym.size.width + 5 + sz.width
      let startX = rect.midX - totalW * 0.5
      sym.draw(at: CGPoint(x: startX, y: rect.midY - sym.size.height * 0.5))
      text.draw(at: CGPoint(x: startX + sym.size.width + 5, y: rect.midY - sz.height * 0.5))
    } else {
      text.draw(at: CGPoint(x: rect.midX - sz.width * 0.5, y: rect.midY - sz.height * 0.5))
    }
  }

  private func drawSculptedDPad(_ ctx: CGContext, visual: NesButtonMask, palette: ChassisPalette) {
    let r = dpadRadius
    let c = dpadCenter

    let dishR = r + (isLandscape ? 8 : 11)
    let dishRect = CGRect(x: c.x - dishR, y: c.y - dishR, width: dishR * 2, height: dishR * 2)
    let dishPath = UIBezierPath(ovalIn: dishRect)
    drawLinearGradient(ctx, path: dishPath, top: palette.wellTop, bottom: palette.wellBottom, rect: dishRect)

    ctx.saveGState()
    dishPath.addClip()
    ctx.setStrokeColor(palette.wellInnerShadow.cgColor)
    ctx.setLineWidth(3.0)
    ctx.addEllipse(in: dishRect.offsetBy(dx: 0, dy: 1.5))
    ctx.strokePath()
    ctx.restoreGState()

    ctx.saveGState()
    ctx.setStrokeColor(palette.wellRimLight.cgColor)
    ctx.setLineWidth(1.2)
    ctx.addArc(center: c, radius: dishR, startAngle: 0.15 * .pi, endAngle: 0.85 * .pi, clockwise: false)
    ctx.strokePath()
    ctx.restoreGState()

    var tiltDx: CGFloat = 0
    var tiltDy: CGFloat = 0
    if visual.contains(.left)  { tiltDx -= 1.4 }
    if visual.contains(.right) { tiltDx += 1.4 }
    if visual.contains(.up)    { tiltDy -= 1.4 }
    if visual.contains(.down)  { tiltDy += 1.4 }

    let pc = CGPoint(x: c.x + tiltDx, y: c.y + tiltDy)
    let armThick = r * 0.62
    let half = armThick * 0.5
    let corner: CGFloat = 7
    let cross = makeCrossPath(center: pc, radius: r, halfThick: half, corner: corner)

    ctx.saveGState()
    ctx.setShadow(
      offset: CGSize(width: -tiltDx * 0.8, height: 3.5 - tiltDy * 0.6),
      blur: 7.0,
      color: UIColor(white: 0, alpha: palette.isDark ? 0.68 : 0.36).cgColor
    )
    palette.dpadBottom.setFill()
    cross.fill()
    ctx.restoreGState()

    let crossBounds = CGRect(x: pc.x - r, y: pc.y - r, width: r * 2, height: r * 2)
    drawLinearGradient(ctx, path: cross, top: palette.dpadTop, bottom: palette.dpadBottom, rect: crossBounds)

    palette.dpadEdge.setStroke()
    cross.lineWidth = 1.1
    cross.stroke()

    ctx.saveGState()
    cross.addClip()
    let activeGlow = palette.accentBase.withAlphaComponent(0.72)
    let armLen = r - half
    if visual.contains(.up) {
      activeGlow.setFill()
      ctx.fill(CGRect(x: pc.x - half, y: pc.y - r, width: armThick, height: armLen + 2))
    }
    if visual.contains(.down) {
      activeGlow.setFill()
      ctx.fill(CGRect(x: pc.x - half, y: pc.y + half - 2, width: armThick, height: armLen + 2))
    }
    if visual.contains(.left) {
      activeGlow.setFill()
      ctx.fill(CGRect(x: pc.x - r, y: pc.y - half, width: armLen + 2, height: armThick))
    }
    if visual.contains(.right) {
      activeGlow.setFill()
      ctx.fill(CGRect(x: pc.x + half - 2, y: pc.y - half, width: armLen + 2, height: armThick))
    }
    ctx.restoreGState()

    drawArmRidges(ctx, center: CGPoint(x: pc.x, y: pc.y - r * 0.66), horizontal: true, length: armThick * 0.44, active: visual.contains(.up), palette: palette)
    drawArmRidges(ctx, center: CGPoint(x: pc.x, y: pc.y + r * 0.66), horizontal: true, length: armThick * 0.44, active: visual.contains(.down), palette: palette)
    drawArmRidges(ctx, center: CGPoint(x: pc.x - r * 0.66, y: pc.y), horizontal: false, length: armThick * 0.44, active: visual.contains(.left), palette: palette)
    drawArmRidges(ctx, center: CGPoint(x: pc.x + r * 0.66, y: pc.y), horizontal: false, length: armThick * 0.44, active: visual.contains(.right), palette: palette)

    let pivotR = armThick * 0.34
    let pivotRect = CGRect(x: pc.x - pivotR, y: pc.y - pivotR, width: pivotR * 2, height: pivotR * 2)
    let pivotPath = UIBezierPath(ovalIn: pivotRect)
    drawLinearGradient(
      ctx,
      path: pivotPath,
      top: UIColor(white: 0.04, alpha: 0.9),
      bottom: UIColor(red: 0.24, green: 0.25, blue: 0.29, alpha: 0.85),
      rect: pivotRect
    )
    UIColor(white: 1.0, alpha: 0.14).setStroke()
    pivotPath.lineWidth = 0.8
    pivotPath.stroke()
  }

  private func makeCrossPath(center c: CGPoint, radius r: CGFloat, halfThick h: CGFloat, corner cr: CGFloat) -> UIBezierPath {
    let p = UIBezierPath()
    p.move(to: CGPoint(x: c.x - h + cr, y: c.y - r))
    p.addLine(to: CGPoint(x: c.x + h - cr, y: c.y - r))
    p.addQuadCurve(to: CGPoint(x: c.x + h, y: c.y - r + cr), controlPoint: CGPoint(x: c.x + h, y: c.y - r))
    p.addLine(to: CGPoint(x: c.x + h, y: c.y - h))
    p.addLine(to: CGPoint(x: c.x + r - cr, y: c.y - h))
    p.addQuadCurve(to: CGPoint(x: c.x + r, y: c.y - h + cr), controlPoint: CGPoint(x: c.x + r, y: c.y - h))
    p.addLine(to: CGPoint(x: c.x + r, y: c.y + h - cr))
    p.addQuadCurve(to: CGPoint(x: c.x + r - cr, y: c.y + h), controlPoint: CGPoint(x: c.x + r, y: c.y + h))
    p.addLine(to: CGPoint(x: c.x + h, y: c.y + h))
    p.addLine(to: CGPoint(x: c.x + h, y: c.y + r - cr))
    p.addQuadCurve(to: CGPoint(x: c.x + h - cr, y: c.y + r), controlPoint: CGPoint(x: c.x + h, y: c.y + r))
    p.addLine(to: CGPoint(x: c.x - h + cr, y: c.y + r))
    p.addQuadCurve(to: CGPoint(x: c.x - h, y: c.y + r - cr), controlPoint: CGPoint(x: c.x - h, y: c.y + r))
    p.addLine(to: CGPoint(x: c.x - h, y: c.y + h))
    p.addLine(to: CGPoint(x: c.x - r + cr, y: c.y + h))
    p.addQuadCurve(to: CGPoint(x: c.x - r, y: c.y + h - cr), controlPoint: CGPoint(x: c.x - r, y: c.y + h))
    p.addLine(to: CGPoint(x: c.x - r, y: c.y - h + cr))
    p.addQuadCurve(to: CGPoint(x: c.x - r + cr, y: c.y - h), controlPoint: CGPoint(x: c.x - r, y: c.y - h))
    p.addLine(to: CGPoint(x: c.x - h, y: c.y - h))
    p.addLine(to: CGPoint(x: c.x - h, y: c.y - r + cr))
    p.addQuadCurve(to: CGPoint(x: c.x - h + cr, y: c.y - r), controlPoint: CGPoint(x: c.x - h, y: c.y - r))
    p.close()
    return p
  }

  private func drawArmRidges(_ ctx: CGContext, center: CGPoint, horizontal: Bool, length: CGFloat, active: Bool, palette: ChassisPalette) {
    let spacing: CGFloat = 5.0
    let halfLen = length * 0.5
    ctx.saveGState()
    ctx.setLineCap(.round)
    for idx in -1...1 {
      let off = CGFloat(idx) * spacing
      if horizontal {
        ctx.setStrokeColor((active ? UIColor(white: 1, alpha: 0.55) : palette.dpadRidgeDark).cgColor)
        ctx.setLineWidth(1.6)
        ctx.move(to: CGPoint(x: center.x - halfLen, y: center.y + off))
        ctx.addLine(to: CGPoint(x: center.x + halfLen, y: center.y + off))
        ctx.strokePath()
        if !active {
          ctx.setStrokeColor(palette.dpadRidgeLight.cgColor)
          ctx.setLineWidth(0.9)
          ctx.move(to: CGPoint(x: center.x - halfLen, y: center.y + off + 1.2))
          ctx.addLine(to: CGPoint(x: center.x + halfLen, y: center.y + off + 1.2))
          ctx.strokePath()
        }
      } else {
        ctx.setStrokeColor((active ? UIColor(white: 1, alpha: 0.55) : palette.dpadRidgeDark).cgColor)
        ctx.setLineWidth(1.6)
        ctx.move(to: CGPoint(x: center.x + off, y: center.y - halfLen))
        ctx.addLine(to: CGPoint(x: center.x + off, y: center.y + halfLen))
        ctx.strokePath()
        if !active {
          ctx.setStrokeColor(palette.dpadRidgeLight.cgColor)
          ctx.setLineWidth(0.9)
          ctx.move(to: CGPoint(x: center.x + off + 1.2, y: center.y - halfLen))
          ctx.addLine(to: CGPoint(x: center.x + off + 1.2, y: center.y + halfLen))
          ctx.strokePath()
        }
      }
    }
    ctx.restoreGState()
  }

  private func drawSculptedActionDeck(_ ctx: CGContext, visual: NesButtonMask, palette: ChassisPalette) {
    if usesTwoButtonStadium {
      let tilt: CGFloat = -18.0 * .pi / 180.0
      ctx.saveGState()
      ctx.translateBy(x: abCenter.x, y: abCenter.y)
      ctx.rotate(by: tilt)

      let cw = abButtonRadius * 5.05
      let ch = abButtonRadius * 2.62
      let wellRect = CGRect(x: -cw * 0.5, y: -ch * 0.5, width: cw, height: ch)
      let wellPath = UIBezierPath(roundedRect: wellRect, cornerRadius: ch * 0.5)

      drawLinearGradient(ctx, path: wellPath, top: palette.wellTop, bottom: palette.wellBottom, rect: wellRect)
      ctx.saveGState()
      wellPath.addClip()
      ctx.setStrokeColor(palette.wellInnerShadow.cgColor)
      ctx.setLineWidth(2.8)
      UIBezierPath(roundedRect: wellRect.offsetBy(dx: 0, dy: 1.5), cornerRadius: ch * 0.5).stroke()
      ctx.restoreGState()
      palette.wellRimLight.setStroke()
      wellPath.lineWidth = 1.0
      wellPath.stroke()
      ctx.restoreGState()

      if showTurboButtons {
        drawAngledTurboButton(ctx, center: turboBCenter, tilt: tilt, label: "TB", pressed: visual.contains(.turboB), palette: palette)
        drawAngledTurboButton(ctx, center: turboACenter, tilt: tilt, label: "TA", pressed: visual.contains(.turboA), palette: palette)
      }
    } else if resolvedDeckKind == .fourDiamond {
      // Milled circular recessed dish matching the D-Pad dish symmetry
      let dishR = abButtonRadius * 2.95
      let dishRect = CGRect(x: abCenter.x - dishR, y: abCenter.y - dishR, width: dishR * 2, height: dishR * 2)
      let dishPath = UIBezierPath(ovalIn: dishRect)
      drawLinearGradient(ctx, path: dishPath, top: palette.wellTop, bottom: palette.wellBottom, rect: dishRect)
      ctx.saveGState()
      dishPath.addClip()
      ctx.setStrokeColor(palette.wellInnerShadow.cgColor)
      ctx.setLineWidth(3.0)
      ctx.addEllipse(in: dishRect.offsetBy(dx: 0, dy: 1.5))
      ctx.strokePath()
      ctx.restoreGState()
      palette.wellRimLight.setStroke()
      dishPath.lineWidth = 1.0
      dishPath.stroke()
    } else {
      // Sculpted rounded-rect fightstick / 6-button deck well (MD & Arcade)
      let wellW = abButtonRadius * 6.45
      let wellH = abButtonRadius * 4.55
      let wellRect = CGRect(x: abCenter.x - wellW * 0.5, y: abCenter.y - wellH * 0.5, width: wellW, height: wellH)
      let wellPath = UIBezierPath(roundedRect: wellRect, cornerRadius: 24)
      drawLinearGradient(ctx, path: wellPath, top: palette.wellTop, bottom: palette.wellBottom, rect: wellRect)
      ctx.saveGState()
      wellPath.addClip()
      ctx.setStrokeColor(palette.wellInnerShadow.cgColor)
      ctx.setLineWidth(2.8)
      UIBezierPath(roundedRect: wellRect.offsetBy(dx: 0, dy: 1.5), cornerRadius: 24).stroke()
      ctx.restoreGState()
      palette.wellRimLight.setStroke()
      wellPath.lineWidth = 1.0
      wellPath.stroke()
    }

    for btn in faceButtons {
      drawDomedActionButton(
        ctx,
        center: btn.center,
        radius: btn.radius,
        label: btn.label,
        pressed: visual.contains(btn.mask),
        primaryAccent: btn.primaryAccent,
        palette: palette
      )
    }
  }

  private func drawDomedActionButton(_ ctx: CGContext, center: CGPoint, radius baseR: CGFloat, label: String, pressed: Bool, primaryAccent: Bool, palette: ChassisPalette) {
    let r = baseR * (pressed ? 0.94 : 1.0)
    let rect = CGRect(x: center.x - r, y: center.y - r, width: r * 2, height: r * 2)
    let circle = UIBezierPath(ovalIn: rect)

    let hi = primaryAccent ? palette.accentHighlight : palette.secondaryCapHighlight
    let mid = primaryAccent ? palette.accentBase : palette.secondaryCapBase
    let deep = primaryAccent ? palette.accentDeep : palette.secondaryCapDeep

    ctx.saveGState()
    ctx.setShadow(
      offset: CGSize(width: 0, height: pressed ? 1.0 : 3.8),
      blur: pressed ? 2.5 : 7.0,
      color: UIColor(white: 0, alpha: palette.isDark ? 0.72 : 0.36).cgColor
    )
    deep.setFill()
    circle.fill()
    ctx.restoreGState()

    ctx.saveGState()
    circle.addClip()
    let cs = CGColorSpaceCreateDeviceRGB()
    let lightCenter = CGPoint(x: center.x - r * 0.28, y: center.y - r * 0.30)
    let colors: [CGColor] = pressed
      ? [palette.accentHighlight.cgColor, palette.accentBase.cgColor, palette.accentDeep.cgColor]
      : [hi.cgColor, mid.cgColor, deep.cgColor]
    if let grad = CGGradient(colorsSpace: cs, colors: colors as CFArray, locations: [0.0, 0.56, 1.0]) {
      ctx.drawRadialGradient(
        grad,
        startCenter: lightCenter,
        startRadius: 0.0,
        endCenter: center,
        endRadius: r * 1.18,
        options: [.drawsBeforeStartLocation, .drawsAfterEndLocation]
      )
    }

    let highlightRect = CGRect(x: center.x - r * 0.72, y: center.y - r * 0.84, width: r * 1.44, height: r * 0.72)
    let specular = UIBezierPath(ovalIn: highlightRect)
    UIColor(white: 1.0, alpha: pressed ? 0.26 : 0.16).setFill()
    specular.fill()
    ctx.restoreGState()

    UIColor(white: 1.0, alpha: pressed ? 0.52 : 0.24).setStroke()
    circle.lineWidth = pressed ? 1.5 : 1.0
    circle.stroke()

    let attr: [NSAttributedString.Key: Any] = [
      .font: UIFont.systemFont(ofSize: max(12, r * 0.56), weight: .bold),
      .foregroundColor: UIColor(white: 1.0, alpha: 0.96),
    ]
    let str = NSAttributedString(string: label, attributes: attr)
    let sz = str.size()
    str.draw(at: CGPoint(x: center.x - sz.width * 0.5, y: center.y - sz.height * 0.5))
  }

  private func drawAngledTurboButton(_ ctx: CGContext, center: CGPoint, tilt: CGFloat, label: String, pressed: Bool, palette: ChassisPalette) {
    ctx.saveGState()
    ctx.translateBy(x: center.x, y: center.y)
    ctx.rotate(by: tilt)

    let w = turboSize.width
    let h = turboSize.height
    let well = UIBezierPath(roundedRect: CGRect(x: -w * 0.5 - 2, y: -h * 0.5 - 2, width: w + 4, height: h + 4), cornerRadius: (h + 4) * 0.5)
    palette.wellTop.setFill()
    well.fill()

    let pillRect = CGRect(x: -w * 0.5, y: -h * 0.5, width: w, height: h)
    let pill = UIBezierPath(roundedRect: pillRect, cornerRadius: h * 0.5)
    if pressed {
      palette.accentHighlight.setFill()
      pill.fill()
    } else {
      drawLinearGradient(ctx, path: pill, top: palette.utilityFillTop, bottom: palette.utilityFillBottom, rect: pillRect)
    }
    palette.utilityBorder.setStroke()
    pill.lineWidth = 0.9
    pill.stroke()

    let attr: [NSAttributedString.Key: Any] = [
      .font: UIFont.monospacedSystemFont(ofSize: 8.5, weight: .bold),
      .foregroundColor: pressed ? UIColor.white : palette.metaLabel,
    ]
    let text = NSAttributedString(string: label, attributes: attr)
    let sz = text.size()
    text.draw(at: CGPoint(x: -sz.width * 0.5, y: -sz.height * 0.5))
    ctx.restoreGState()
  }

  private func drawAngledMetaButton(_ ctx: CGContext, center: CGPoint, label: String, pressed: Bool, palette: ChassisPalette) {
    let angle: CGFloat = isLandscape ? (-14.0 * .pi / 180.0) : (-22.0 * .pi / 180.0)
    let w = metaSize.width
    let h = metaSize.height

    ctx.saveGState()
    ctx.translateBy(x: center.x, y: center.y)
    ctx.rotate(by: angle)

    let socket = UIBezierPath(roundedRect: CGRect(x: -w * 0.5 - 3, y: -h * 0.5 - 3, width: w + 6, height: h + 6), cornerRadius: (h + 6) * 0.5)
    palette.wellTop.setFill()
    socket.fill()
    palette.wellRimLight.setStroke()
    socket.lineWidth = 0.8
    socket.stroke()

    let capRect = CGRect(x: -w * 0.5, y: -h * 0.5, width: w, height: h)
    let cap = UIBezierPath(roundedRect: capRect, cornerRadius: h * 0.5)
    ctx.saveGState()
    if !pressed {
      ctx.setShadow(offset: CGSize(width: 0, height: 1.5), blur: 2.5, color: UIColor(white: 0, alpha: 0.35).cgColor)
    }
    (pressed ? palette.metaFillPressed : palette.metaFill).setFill()
    cap.fill()
    ctx.restoreGState()

    UIColor(white: 1.0, alpha: pressed ? 0.35 : 0.14).setStroke()
    cap.lineWidth = 0.8
    cap.stroke()
    ctx.restoreGState()

    let attr: [NSAttributedString.Key: Any] = [
      .font: UIFont.systemFont(ofSize: 8.5, weight: .bold),
      .foregroundColor: palette.metaLabel,
      .kern: 1.2,
    ]
    let str = NSAttributedString(string: label, attributes: attr)
    let sz = str.size()
    str.draw(at: CGPoint(x: center.x - sz.width * 0.5, y: center.y + h * 0.5 + 9))
  }

  private func drawSpeakerGrille(_ ctx: CGContext, palette: ChassisPalette) {
    if isLandscape { return }
    let slotCount = 5
    let slotW: CGFloat = 2.8
    let slotH: CGFloat = 26
    let spacing: CGFloat = 7.6
    let originX: CGFloat = bounds.width - 54
    let originY: CGFloat = bounds.height - max(safeAreaInsets.bottom, 22) - 44

    ctx.saveGState()
    ctx.translateBy(x: originX, y: originY)
    ctx.rotate(by: -26.0 * .pi / 180.0)
    for i in 0..<slotCount {
      let x = CGFloat(i - slotCount / 2) * spacing
      let rect = CGRect(x: x - slotW * 0.5, y: -slotH * 0.5, width: slotW, height: slotH)
      let p = UIBezierPath(roundedRect: rect, cornerRadius: slotW * 0.5)
      palette.speakerSlot.setFill()
      p.fill()
      let hi = UIBezierPath(roundedRect: rect.offsetBy(dx: 0.7, dy: 0.7), cornerRadius: slotW * 0.5)
      palette.speakerHighlight.setStroke()
      hi.lineWidth = 0.6
      hi.stroke()
    }
    ctx.restoreGState()
  }
}
