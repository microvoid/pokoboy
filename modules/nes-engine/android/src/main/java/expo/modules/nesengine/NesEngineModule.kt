package expo.modules.nesengine

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import java.io.File
import java.io.FileOutputStream

class NesEngineModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("NesEngine")

    AsyncFunction("saveState") { filePath: String ->
      NesPlayerView.activeInstance?.saveState(filePath) ?: NesCoreJni.nativeSaveState(filePath)
    }

    AsyncFunction("loadState") { filePath: String ->
      NesPlayerView.activeInstance?.loadState(filePath) ?: NesCoreJni.nativeLoadState(filePath)
    }

    AsyncFunction("captureThumbnail") { filePath: String ->
      NesPlayerView.activeInstance?.captureThumbnail(filePath) ?: false
    }

    AsyncFunction("resetGame") {
      NesPlayerView.activeInstance?.resetGame()
      true
    }

    AsyncFunction("unloadRom") {
      NesPlayerView.activeInstance?.setPaused(true)
      NesCoreJni.nativeUnloadRom()
      true
    }

    AsyncFunction("installStarterPack") { romsDir: String, thumbsDir: String ->
      val ctx = appContext.reactContext ?: return@AsyncFunction emptyList<Map<String, Any>>()
      val assets = ctx.assets
      val manifestText = try {
        assets.open("starter-roms/manifest.json").bufferedReader().use { it.readText() }
      } catch (_: Throwable) {
        return@AsyncFunction emptyList<Map<String, Any>>()
      }
      val arr = JSONArray(manifestText)
      File(romsDir).mkdirs()
      File(thumbsDir).mkdirs()
      val out = mutableListOf<Map<String, Any>>()

      for (i in 0 until arr.length()) {
        val obj = arr.getJSONObject(i)
        val sha = obj.getString("sha256")
        val system = obj.getString("system")
        val title = obj.getString("title")
        val fileName = obj.getString("fileName")
        val thumbFile = obj.getString("thumbFile")
        val mapper = obj.optInt("mapper", 0)
        val romBytes = obj.optInt("romBytes", 0)
        val preserveName = obj.optBoolean("preserveName", false)
        val order = obj.optInt("order", i)

        val ext = fileName.substringAfterLast('.', "bin")
        val dstRomFile = if (preserveName) {
          val bucket = File(romsDir, "arc_${sha.take(8)}").apply { mkdirs() }
          File(bucket, fileName)
        } else {
          File(romsDir, "$sha.$ext")
        }
        if (!dstRomFile.exists()) {
          assets.open("starter-roms/$fileName").use { input ->
            FileOutputStream(dstRomFile).use { output -> input.copyTo(output) }
          }
        }

        val dstThumbFile = File(thumbsDir, "$sha.png")
        if (!dstThumbFile.exists()) {
          try {
            assets.open("starter-roms/$thumbFile").use { input ->
              FileOutputStream(dstThumbFile).use { output -> input.copyTo(output) }
            }
          } catch (_: Throwable) {}
        }

        out.add(
          mapOf(
            "sha256" to sha,
            "system" to system,
            "title" to title,
            "fileName" to fileName,
            "romPath" to dstRomFile.absolutePath,
            "thumbnailPath" to if (dstThumbFile.exists()) dstThumbFile.absolutePath else "",
            "mapper" to mapper,
            "romBytes" to romBytes,
            "order" to order
          )
        )
      }
      out
    }

    View(NesPlayerView::class) {
      Events(
        "onPauseRequested",
        "onQuickSaveRequested",
        "onRotateRequested",
        "onHardwareControllerChange",
        "onLayoutEditFinished",
        "onRomStatusChange"
      )

      Prop("romPath") { view: NesPlayerView, path: String ->
        view.setRomPath(path)
      }

      Prop("systemType") { view: NesPlayerView, system: String ->
        view.setSystemType(system)
      }

      Prop("gamepadLayout") { view: NesPlayerView, mode: String ->
        view.setGamepadLayout(mode)
      }

      Prop("paused") { view: NesPlayerView, paused: Boolean ->
        view.setPaused(paused)
      }

      Prop("muted") { view: NesPlayerView, muted: Boolean ->
        view.setMuted(muted)
      }

      Prop("hapticStrength") { view: NesPlayerView, strength: String ->
        view.setHapticStrength(strength)
      }

      Prop("showTurbo") { view: NesPlayerView, show: Boolean ->
        view.setShowTurbo(show)
      }

      Prop("editLayoutMode") { view: NesPlayerView, editing: Boolean ->
        view.setEditLayoutMode(editing)
      }

      Prop("locale") { view: NesPlayerView, code: String ->
        view.setLocale(code)
      }
    }
  }
}
