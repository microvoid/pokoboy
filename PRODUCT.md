# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Stack

Expo Prebuild (CNG, TypeScript, New Architecture) + Local Expo Native Module (`modules/nes-engine`: Swift/UIKit/QuartzCore/AudioUnit/CoreHaptics/GCController on iOS; Kotlin/Android View/AudioTrack/VibrationEffect/InputDevice on Android; unified C++ `RetroCoreRouter` dynamically loading 5 isolated open-source libretro cores: FCEUmm, mGBA, Snes9x 2010, Genesis Plus GX, and FinalBurn Neo).

## Users

Mobile retro-game players on iPhone and Android who want to scan a retro ROM QR code (NES, GBA, GBC/GB, SNES, MD/SMS, or Arcade `.zip`) and start playing immediately with physical-grade native controller responsiveness.

## Product Purpose

Deliver the shortest possible path from scanning a ROM QR code to playing at locked native frame rates with sculpted, console-authentic tactile controls, paired with a minimal local play history list and automatic progress preservation.

## Positioning

Unlike bloated retro frontends buried in menus or laggy JS-bridge touch overlays, PokoBoy keeps only 3 focused surfaces (Library, Scanner, Player), auto-detects console format with zero manual core-picking ceremony, supports full bilingual `zh-CN` / `en` localization across RN & native controls, and executes the entire play & controller pipeline in 100% Native/C++ code.

## Operating Context

- Single-handed or two-handed portrait play ("Pocket Handheld" grip) and two-handed landscape play ("Full-Immersion Handheld" with 0% viewport occlusion).
- Dynamic per-console viewport framing (`4:3` NES/SNES/MD/Arcade, `3:2` GBA, `10:9` GB/GBC, `3:4` vertical Arcade) with a unified default **4-Button Diamond (`X/Y/A/B`) + `L/R` Shoulders** layout across all consoles for consistent muscle memory, plus instant in-game Pause Settings switching (`4 键` / `自动` / `2 键` / `6 键`).
- Optional Bluetooth / USB-C hardware controller play (`GCController` on iOS, `InputDevice` on Android) where virtual controls gracefully recede upon real input.
- Offline-first local ROM cache with SHA-256 deduplication and silent Auto-Savestate + pixel frame thumbnails on pause/background.

## Capabilities and Constraints

- Dual-platform iOS + Android React Native codebase following iOS HIG and Android Material 3 natively on each OS.
- QR scan supports direct ROM URLs (`.nes`, `.gba`, `.gbc`, `.gb`, `.sfc`, `.smc`, `.md`, `.sms`), console `.zip` auto-extraction, and FBNeo Arcade `.zip` basename preservation up to 64 MB.
- Unified C++ 48 kHz stereo audio resampler normalizing core sample rates (`32040 Hz` SNES, `32768 Hz` GBA, `44100 Hz` MD, `48000 Hz` NES/Arcade, `131072 Hz` GB/GBC) with zero audio glitches.
- Explicit anti-goals: no user accounts, no ROM store, no social feeds, no manual core-selector labyrinth, no bottom tab bar.

## Product Principles

1. **Zero ceremony from scan to play**: Scanning a valid ROM QR code downloads, auto-detects the console, routes to the matching native core, and launches straight into gameplay with zero confirmation dialogs.
2. **Native feel is non-negotiable**: Touch input, haptics, pixel rendering, audio, and external gamepads run 100% natively without crossing the React Native JS bridge during gameplay.
3. **Morph per console, restructure per posture**: Gamepads morph cleanly to match the active hardware (2-btn, L/R shoulders, 4-btn diamond, 6-btn arcade) while preserving Famicom Ceramic / Anodized Obsidian materiality.
4. **Never lose a run**: Pausing, backgrounding, or controller disconnection automatically saves state and captures a crisp pixel thumbnail.
