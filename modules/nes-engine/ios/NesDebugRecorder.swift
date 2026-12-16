#if DEBUG
import AVFoundation
import UIKit

/// Debug-only in-process UIWindow screen recorder (30 fps H.264) for automated
/// iOS Simulator acceptance videos without requiring host Simulator recording locks.
final class NesDebugRecorder {
  static let shared = NesDebugRecorder()

  private var writer: AVAssetWriter?
  private var input: AVAssetWriterInput?
  private var adaptor: AVAssetWriterInputPixelBufferAdaptor?
  private var displayLink: CADisplayLink?
  private var startTimestamp: CFTimeInterval = 0
  private var lastWrittenPts: CMTime = .invalid
  private var isRecording = false
  private var videoSize = CGSize(width: 604, height: 1312)
  private var outputURL: URL?

  func start(toPath path: String) -> Bool {
    guard !isRecording else { return false }
    let url = URL(fileURLWithPath: path)
    try? FileManager.default.removeItem(at: url)

    // Match active window aspect cleanly (even dimensions for H.264)
    if let win = activeWindows().first {
      let scale: CGFloat = 1.5
      let w = Int(round(win.bounds.width * scale)) & ~1
      let h = Int(round(win.bounds.height * scale)) & ~1
      if w >= 200 && h >= 200 {
        videoSize = CGSize(width: w, height: h)
      }
    }

    do {
      let aw = try AVAssetWriter(outputURL: url, fileType: .mp4)
      let settings: [String: Any] = [
        AVVideoCodecKey: AVVideoCodecType.h264,
        AVVideoWidthKey: Int(videoSize.width),
        AVVideoHeightKey: Int(videoSize.height),
        AVVideoCompressionPropertiesKey: [
          AVVideoAverageBitRateKey: 2_800_000,
          AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
        ],
      ]
      let vi = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
      vi.expectsMediaDataInRealTime = true
      let attrs: [String: Any] = [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: Int(videoSize.width),
        kCVPixelBufferHeightKey as String: Int(videoSize.height),
        kCVPixelBufferCGImageCompatibilityKey as String: true,
        kCVPixelBufferCGBitmapContextCompatibilityKey as String: true,
      ]
      let ad = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: vi, sourcePixelBufferAttributes: attrs)
      guard aw.canAdd(vi) else { return false }
      aw.add(vi)
      guard aw.startWriting() else { return false }
      aw.startSession(atSourceTime: .zero)

      writer = aw
      input = vi
      adaptor = ad
      outputURL = url
      startTimestamp = 0
      lastWrittenPts = .invalid
      isRecording = true

      let link = CADisplayLink(target: self, selector: #selector(onTick(_:)))
      if #available(iOS 15.0, *) {
        link.preferredFrameRateRange = CAFrameRateRange(minimum: 30, maximum: 30, preferred: 30)
      } else {
        link.preferredFramesPerSecond = 30
      }
      link.add(to: .main, forMode: .common)
      displayLink = link
      return true
    } catch {
      NSLog("[NesDebugRecorder] start failed: %@", error.localizedDescription)
      return false
    }
  }

  func stop(completion: @escaping (Bool) -> Void) {
    guard isRecording else {
      completion(false)
      return
    }
    isRecording = false
    displayLink?.invalidate()
    displayLink = nil
    input?.markAsFinished()
    guard let aw = writer else {
      completion(false)
      return
    }
    aw.finishWriting { [weak self] in
      let ok = (aw.status == .completed)
      self?.writer = nil
      self?.input = nil
      self?.adaptor = nil
      completion(ok)
    }
  }

  private func activeWindows() -> [UIWindow] {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let wins = scenes.flatMap { $0.windows }.filter { !$0.isHidden && $0.alpha > 0.01 }
    return wins.sorted { $0.windowLevel.rawValue < $1.windowLevel.rawValue }
  }

  @objc private func onTick(_ link: CADisplayLink) {
    guard isRecording,
          let vi = input, vi.isReadyForMoreMediaData,
          let ad = adaptor,
          let pool = ad.pixelBufferPool else {
      return
    }
    if startTimestamp == 0 {
      startTimestamp = link.timestamp
    }
    let elapsed = max(0, link.timestamp - startTimestamp)
    let pts = CMTime(seconds: elapsed, preferredTimescale: 600)
    if lastWrittenPts.isValid && CMTimeCompare(pts, lastWrittenPts) <= 0 {
      return
    }

    var pbOpt: CVPixelBuffer?
    guard CVPixelBufferPoolCreatePixelBuffer(kCFAllocatorDefault, pool, &pbOpt) == kCVReturnSuccess,
          let pb = pbOpt else {
      return
    }

    CVPixelBufferLockBaseAddress(pb, [])
    defer { CVPixelBufferUnlockBaseAddress(pb, []) }

    let w = Int(videoSize.width)
    let h = Int(videoSize.height)
    let cs = CGColorSpaceCreateDeviceRGB()
    let bitmapInfo = CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue
    guard let ctx = CGContext(
      data: CVPixelBufferGetBaseAddress(pb),
      width: w,
      height: h,
      bitsPerComponent: 8,
      bytesPerRow: CVPixelBufferGetBytesPerRow(pb),
      space: cs,
      bitmapInfo: bitmapInfo
    ) else {
      return
    }

    // Matte dark background for aspect-fit when window rotates to landscape
    ctx.setFillColor(red: 0.055, green: 0.055, blue: 0.068, alpha: 1.0)
    ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))

    // Flip Y for UIKit coordinate space
    ctx.translateBy(x: 0, y: CGFloat(h))
    ctx.scaleBy(x: 1, y: -1)

    let wins = activeWindows()
    for win in wins {
      let wb = win.bounds
      guard wb.width > 1, wb.height > 1 else { continue }
      ctx.saveGState()
      let sx = CGFloat(w) / wb.width
      let sy = CGFloat(h) / wb.height
      let fitScale = min(sx, sy)
      let drawW = wb.width * fitScale
      let drawH = wb.height * fitScale
      let dx = (CGFloat(w) - drawW) * 0.5
      let dy = (CGFloat(h) - drawH) * 0.5
      ctx.translateBy(x: dx, y: dy)
      ctx.scaleBy(x: fitScale, y: fitScale)
      win.layer.render(in: ctx)
      ctx.restoreGState()
    }

    if ad.append(pb, withPresentationTime: pts) {
      lastWrittenPts = pts
    }
  }
}
#endif
