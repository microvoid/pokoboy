import AVFoundation
import Foundation

final class NesAudioEngine {
  private let engine = AVAudioEngine()
  private var sourceNode: AVAudioSourceNode?
  private var isRunning = false
  private var isMuted = false
  private var currentSampleRate: Double = 48000.0

  func start(sampleRate: Double = 48000.0) {
    let targetRate = sampleRate > 8000 ? sampleRate : 48000.0
    if isRunning && abs(targetRate - currentSampleRate) < 1.0 {
      return
    }
    stop()
    currentSampleRate = targetRate

    do {
      let session = AVAudioSession.sharedInstance()
      try session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
      try session.setPreferredSampleRate(targetRate)
      try session.setPreferredIOBufferDuration(0.008)
      try session.setActive(true)
    } catch {
      // Simulator or audio route fallback — continue gracefully
    }

    guard let format = AVAudioFormat(
      commonFormat: .pcmFormatFloat32,
      sampleRate: targetRate,
      channels: 2,
      interleaved: false
    ) else {
      return
    }

    let maxScratchFrames = 4096
    let scratch = UnsafeMutablePointer<Int16>.allocate(capacity: maxScratchFrames * 2)

    let node = AVAudioSourceNode(format: format) { [weak self] _, _, frameCount, audioBufferList -> OSStatus in
      let abl = UnsafeMutableAudioBufferListPointer(audioBufferList)
      let frames = Int(frameCount)
      let leftBuf = abl[0].mData?.assumingMemoryBound(to: Float.self)
      let rightBuf = abl.count > 1 ? abl[1].mData?.assumingMemoryBound(to: Float.self) : nil

      guard let self = self, !self.isMuted else {
        if let l = leftBuf { memset(l, 0, frames * MemoryLayout<Float>.size) }
        if let r = rightBuf { memset(r, 0, frames * MemoryLayout<Float>.size) }
        return noErr
      }

      var offset = 0
      let invScale: Float = 1.0 / 32768.0
      while offset < frames {
        let chunk = min(frames - offset, maxScratchFrames)
        _ = NesCoreBridge.readAudioFrames(toBuffer: scratch, maxFrames: UInt(chunk))
        for i in 0..<chunk {
          let lVal = Float(scratch[i * 2]) * invScale
          let rVal = Float(scratch[i * 2 + 1]) * invScale
          leftBuf?[offset + i] = lVal
          rightBuf?[offset + i] = rVal
        }
        offset += chunk
      }
      return noErr
    }

    // Store cleanup handle on deallocation via stop()
    self.scratchBuffer = scratch
    self.sourceNode = node
    engine.attach(node)
    engine.connect(node, to: engine.mainMixerNode, format: format)
    engine.mainMixerNode.outputVolume = 1.0

    do {
      try engine.start()
      isRunning = true
    } catch {
      isRunning = false
    }
  }

  private var scratchBuffer: UnsafeMutablePointer<Int16>?

  func setMuted(_ muted: Bool) {
    isMuted = muted
    engine.mainMixerNode.outputVolume = muted ? 0.0 : 1.0
  }

  func stop() {
    if isRunning {
      engine.stop()
      isRunning = false
    }
    if let node = sourceNode {
      engine.detach(node)
      sourceNode = nil
    }
    if let buf = scratchBuffer {
      buf.deallocate()
      scratchBuffer = nil
    }
  }

  deinit {
    stop()
  }
}
