import ExpoModulesCore

public class NesEngineModule: Module {
  private func onMainSync<T>(_ block: () -> T) -> T {
    if Thread.isMainThread { return block() }
    return DispatchQueue.main.sync(execute: block)
  }

  public func definition() -> ModuleDefinition {
    Name("NesEngine")

    AsyncFunction("saveState") { (filePath: String) -> Bool in
      return self.onMainSync {
        return NesPlayerView.activeInstance?.saveState(toPath: filePath) ?? NesCoreBridge.saveState(toPath: filePath)
      }
    }

    AsyncFunction("loadState") { (filePath: String) -> Bool in
      return self.onMainSync {
        return NesPlayerView.activeInstance?.loadState(fromPath: filePath) ?? NesCoreBridge.loadState(fromPath: filePath)
      }
    }

    AsyncFunction("captureThumbnail") { (filePath: String) -> Bool in
      return self.onMainSync {
        return NesPlayerView.activeInstance?.captureThumbnail(toPath: filePath) ?? false
      }
    }

    AsyncFunction("resetGame") { () -> Bool in
      self.onMainSync {
        NesPlayerView.activeInstance?.resetGame()
      }
      return true
    }

    AsyncFunction("unloadRom") { () -> Bool in
      self.onMainSync {
        NesPlayerView.activeInstance?.setPaused(true)
        NesCoreBridge.unloadRom()
      }
      return true
    }

    AsyncFunction("installStarterPack") { (romsDir: String, thumbsDir: String) -> [[String: Any]] in
      let fm = FileManager.default
      let podBundle = Bundle(for: NesEngineModule.self)
      let starterBundle: Bundle? =
        podBundle.url(forResource: "NesStarterRoms", withExtension: "bundle").flatMap { Bundle(url: $0) }
        ?? Bundle.main.url(forResource: "NesStarterRoms", withExtension: "bundle").flatMap { Bundle(url: $0) }
      guard let bundle = starterBundle,
            let manifestUrl = bundle.url(forResource: "manifest", withExtension: "json"),
            let manifestData = try? Data(contentsOf: manifestUrl),
            let items = try? JSONSerialization.jsonObject(with: manifestData) as? [[String: Any]] else {
        return []
      }

      try? fm.createDirectory(atPath: romsDir, withIntermediateDirectories: true)
      try? fm.createDirectory(atPath: thumbsDir, withIntermediateDirectories: true)

      var installed: [[String: Any]] = []
      for item in items {
        guard let sha = item["sha256"] as? String,
              let system = item["system"] as? String,
              let title = item["title"] as? String,
              let fileName = item["fileName"] as? String,
              let thumbFile = item["thumbFile"] as? String else { continue }
        let mapper = item["mapper"] as? Int ?? 0
        let romBytes = item["romBytes"] as? Int ?? 0
        let preserveName = item["preserveName"] as? Bool ?? false
        let order = item["order"] as? Int ?? 0

        let nsFile = fileName as NSString
        let romBase = nsFile.deletingPathExtension
        let romExt = nsFile.pathExtension
        guard let srcRomUrl = bundle.url(forResource: romBase, withExtension: romExt) else { continue }

        let dstRomPath: String
        if preserveName {
          let bucket = (romsDir as NSString).appendingPathComponent("arc_\(String(sha.prefix(8)))")
          try? fm.createDirectory(atPath: bucket, withIntermediateDirectories: true)
          dstRomPath = (bucket as NSString).appendingPathComponent(fileName)
        } else {
          dstRomPath = (romsDir as NSString).appendingPathComponent("\(sha).\(romExt)")
        }
        if !fm.fileExists(atPath: dstRomPath) {
          try? fm.copyItem(atPath: srcRomUrl.path, toPath: dstRomPath)
        }

        let nsThumb = thumbFile as NSString
        var dstThumbPath = ""
        if let srcThumbUrl = bundle.url(forResource: nsThumb.deletingPathExtension, withExtension: nsThumb.pathExtension) {
          let candidate = (thumbsDir as NSString).appendingPathComponent("\(sha).png")
          if !fm.fileExists(atPath: candidate) {
            try? fm.copyItem(atPath: srcThumbUrl.path, toPath: candidate)
          }
          if fm.fileExists(atPath: candidate) {
            dstThumbPath = candidate
          }
        }

        installed.append([
          "sha256": sha,
          "system": system,
          "title": title,
          "fileName": fileName,
          "romPath": dstRomPath,
          "thumbnailPath": dstThumbPath,
          "mapper": mapper,
          "romBytes": romBytes,
          "order": order,
        ])
      }
      return installed
    }

    Function("setDebugHardwarePad") { (mask: Int) in
      DispatchQueue.main.async {
        NesPlayerView.activeInstance?.injectHardwareMask(UInt16(mask & 0xFFFF))
      }
    }

    AsyncFunction("startDebugRecording") { (path: String) -> Bool in
#if DEBUG
      return self.onMainSync {
        return NesDebugRecorder.shared.start(toPath: path)
      }
#else
      return false
#endif
    }

    AsyncFunction("stopDebugRecording") { (promise: Promise) in
#if DEBUG
      DispatchQueue.main.async {
        NesDebugRecorder.shared.stop { ok in
          promise.resolve(ok)
        }
      }
#else
      promise.resolve(false)
#endif
    }

    View(NesPlayerView.self) {
      Events(
        "onPauseRequested",
        "onQuickSaveRequested",
        "onRotateRequested",
        "onHardwareControllerChange",
        "onLayoutEditFinished",
        "onRomStatusChange"
      )

      Prop("romPath") { (view: NesPlayerView, path: String) in
        view.setRomPath(path)
      }

      Prop("systemType") { (view: NesPlayerView, system: String) in
        view.setSystemType(system)
      }

      Prop("gamepadLayout") { (view: NesPlayerView, mode: String) in
        view.setGamepadLayout(mode)
      }

      Prop("paused") { (view: NesPlayerView, paused: Bool) in
        view.setPaused(paused)
      }

      Prop("muted") { (view: NesPlayerView, muted: Bool) in
        view.setMuted(muted)
      }

      Prop("hapticStrength") { (view: NesPlayerView, strength: String) in
        view.setHapticStrength(strength)
      }

      Prop("showTurbo") { (view: NesPlayerView, show: Bool) in
        view.setShowTurbo(show)
      }

      Prop("editLayoutMode") { (view: NesPlayerView, editing: Bool) in
        view.setEditLayoutMode(editing)
      }

      Prop("locale") { (view: NesPlayerView, code: String) in
        view.setLocale(code)
      }
    }
  }
}
