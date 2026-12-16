# PokoBoy（啵咔小子）— Open-Source Multi-Console Handheld for React Native

Dual-platform (**iOS + Android**) open-source retro handheld emulator built with React Native / Expo Modules, 5 isolated native **libretro** C/C++ cores, QR scan-to-play (`pokoboy://`), minimal library history, built-in **bilingual i18n (`zh-CN` / `en`)**, and a **100% native zero-JS-bridge sculpted handheld gamepad**.

## Supported Consoles & Native Cores

By default, all consoles share one unified modern handheld layout (**Cross D-Pad + 4-Button Diamond `X/Y/A/B` + Machined `L/R` Shoulders**; on 2-button systems `X/Y/L/R` act as physical Turbo A/B), and the Pause Sheet lets you switch live between **`4 键` (Default)**, **`自动` (Per-Console Classic)**, **`2 键`**, and **`6 键`**.

| Console | Formats | Native Core | Aspect Ratio | Unified 4-Btn (`4 键`) Mapping |
| :--- | :--- | :--- | :--- | :--- |
| **NES / Famicom** | `.nes`, `.zip` | `CoreFCEUmm` | `4:3` | `A/B` + `X/R = Turbo A`, `Y/L = Turbo B` |
| **GBA** | `.gba`, `.zip` | `CoreMGBA` (built-in HLE BIOS) | `3:2` | `A/B` + `L/R` Shoulders + `X/Y = Turbo A/B` |
| **GB / GBC** | `.gb`, `.gbc`, `.zip` | `CoreMGBA` | `10:9` | `A/B` + `X/R = Turbo A`, `Y/L = Turbo B` |
| **SNES / SFC** | `.sfc`, `.smc`, `.fig`, `.zip` | `CoreSnes9x` | `4:3` | `Y/B/X/A` + `L/R` Shoulders |
| **Sega MD / SMS / GG** | `.md`, `.gen`, `.bin`, `.smd`, `.sms`, `.gg` | `CoreGenPlus` | `4:3` | `Y/B/A = A/B/C`, `L/X/R = X/Y/Z` + `MODE/START` |
| **Arcade (街机)** | `.zip` | `CoreFBNeo` | `4:3` / `3:4` | `B/A/Y/X/L/R = Btn 1..6` + `COIN/START` |

## Bundled Starter Games (12 Legal Open-Source / Freeware Classics)

First launch automatically installs **12 verified, legally freely distributable classics** offline (2 per platform, ~7.6 MB total) with crisp rendered pixel art thumbnails so players can play immediately without scanning a QR code first:
- **NES**: *Twin Dragons*, *Super Tilt Bro.*
- **GBA**: *Apotris*, *Anguna: Warriors of Virtue*
- **GBC / GB**: *Fatal Flame*, *2048 Pocket*
- **SNES**: *Classic Kong Complete*, *Super Boss Gaiden*
- **MD / Genesis**: *Fix-It Felix Jr.*, *Miniplanets*
- **Arcade**: *Gridlee* (Videa 1982, MAMEdev official freeware), *Robby Roto* (Bally/Midway 1981, MAMEdev official freeware)

## Real Multi-Core Batch Verification Results

Verified via `scripts/batch-verify-roms.py` running `scripts/batch_runner.cpp` against the exact production `NesCoreWrapper.cpp` (`dlopen` router + 48 kHz audio resampler + video capture + save-state round-trip):

| System | Core | Legal ROMs Tested | Verified Passing (Video + 48kHz Audio + SaveState) | Pass Rate |
| :--- | :--- | :---: | :---: | :---: |
| **NES / FC** | `CoreFCEUmm` | 145 | **144** | 99.3% |
| **GBA** | `CoreMGBA` | 120 | **113** | 94.2% |
| **GBC** | `CoreMGBA` | 115 | **108** | 93.9% |
| **GB** | `CoreMGBA` | 115 | **111** | 96.5% |
| **SNES / SFC** | `CoreSnes9x` | 125 | **113** | 90.4% |
| **Sega MD / SMS** | `CoreGenPlus` | 137 | **133** | 97.1% |
| **Arcade** | `CoreFBNeo` | 22 (MAMEdev official freeware) | **10** (12 MAME-only zips rejected cleanly) | 100% of FBNeo-supported freeware |
| **Total** | **5 Native Cores** | **779** | **732** | **94.0%** |

## Architecture Highlights

- **Zero-Symbol-Collision Core Isolation**: Each upstream core is compiled into its own embedded dynamic framework (`CoreFCEUmm.framework`, `CoreMGBA.framework`, `CoreSnes9x.framework`, `CoreGenPlus.framework`, `CoreFBNeo.framework` on iOS; `libcore_*.so` on Android) and dynamically loaded with `dlopen(..., RTLD_LOCAL)` by `modules/nes-engine/cpp/NesCoreWrapper.cpp`.
- **Unified 48 kHz Audio Resampler**: Arbitrary core rates (`32040 Hz` SNES, `32768 Hz` GBA, `44100 Hz` MD, `48000 Hz` NES/Arcade, `131072 Hz` GB/GBC) are resampled smoothly in C++ to lock-free 48 kHz stereo PCM.
- **100% Native Zero-Bridge Gamepad**: Touch tracking (`UITouch` / Android `MotionEvent`), CoreHaptics / `VibrationEffect`, and `GCController` / `InputDevice` write atomically to C++ bitmasks with zero JS thread hop.
- **Dual-Theme Industrial Handheld Materiality**: Famicom Warm Ceramic (Light) & Anodized Obsidian (Dark), obsidian glass screen lens with Power LED and dynamic `POKOBOY · <SYSTEM>` silkscreen wordmark.
- **Full Bilingual i18n (`zh-CN` + `en`)**: Auto-detects OS locale on launch, persists language choice in SQLite (`Auto` / `中文` / `EN`) in the Pause Sheet, and localizes both React Native screens and native UIKit/Android Canvas gamepad pills & edit overlays. Parity checked via `npm run i18n:check`.

## Build & Run

```bash
# 1. Install JS dependencies
npm install

# 2. Run static checks (TypeScript + i18n 1:1 parity + ROM & Starter Pack tests)
npx tsc --noEmit && npm run i18n:check && npm run test:rom

# 3. iOS: Build 5 universal XCFrameworks & run / install to iPhone
./scripts/install-on-iphone.sh

# 4. Android: Automated via GitHub Actions CI (.github/workflows/android-apk.yml)
# Download PokoBoy-android-arm64.apk directly from GitHub Releases (tag: android-latest)
```

## License

Open-source (**GPL-3.0-or-later** for app/gamepad/router; **Non-Commercial** when distributed with Snes9x 2010, Genesis Plus GX, and FinalBurn Neo). See [LICENSE](./LICENSE) and [THIRD_PARTY_LICENSES.md](./THIRD_PARTY_LICENSES.md).
