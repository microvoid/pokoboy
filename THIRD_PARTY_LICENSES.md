# Third-Party Open-Source Emulator Cores & Attributions

PokoBoy routes each console format to its own isolated dynamic core library (`dlopen(..., RTLD_LOCAL)`) with zero symbol collisions:

| System | Extensions | Core Binary | Upstream Project | License | Commercial Use |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **NES / Famicom** | `.nes`, `.unf` | `CoreFCEUmm` | [libretro/libretro-fceumm](https://github.com/libretro/libretro-fceumm) | GPL-2.0-or-later | Allowed (GPLv2+ source disclosure) |
| **GBA / GBC / GB** | `.gba`, `.gbc`, `.gb` | `CoreMGBA` | [mgba-emu/mgba](https://github.com/mgba-emu/mgba) | MPL-2.0 | Allowed (MPL-2.0 file-level disclosure) |
| **SNES / SFC** | `.sfc`, `.smc`, `.fig`, `.swc` | `CoreSnes9x` | [libretro/snes9x2010](https://github.com/libretro/snes9x2010) | Snes9x Non-Commercial | **Non-Commercial Only** |
| **Sega MD / Genesis / SMS / GG** | `.md`, `.gen`, `.bin`, `.smd`, `.sms`, `.gg` | `CoreGenPlus` | [libretro/Genesis-Plus-GX](https://github.com/libretro/Genesis-Plus-GX) | BSD-like Non-Commercial | **Non-Commercial Only** |
| **Arcade (CPS1/2/3, NeoGeo, Classic)** | `.zip` | `CoreFBNeo` | [libretro/FBNeo](https://github.com/libretro/FBNeo) | FBNeo Non-Commercial | **Non-Commercial Only** |

## Local Patch Applied

- `scripts/patches/snes9x2010-homebrew-romsize.patch`: Mirrors Snes9x 2010's existing BS-X / Sufami Turbo `CalculatedSize`-based `Memory.ROMSize` fallback for 32KB/64KB SNES homebrew ROMs whose header byte `0x7FD7` is unpopulated (`0..6`).

## Bundled Starter Pack Attributions (12 Legal Open-Source / Public-Domain / Authorized Freeware Titles)

All 12 pre-installed starter ROMs in `modules/nes-engine/assets/starter-roms/` are legally freely distributable homebrews, public-domain works, or officially authorized MAMEdev freeware:
- **Twin Dragons** (NES) — Broke Studio / Antoine Gohin (NESdev Compo Freeware ROM)
- **Super Tilt Bro.** (NES) — Sylvain Gadrat (Open Source / Freeware)
- **Apotris** (GBA) — akouzoukos (Open Source GPLv3 / Freeware GBA release)
- **Anguna: Warriors of Virtue** (GBA) — Nathan Tolbert (Open Source / Freeware GBA release)
- **Fatal Flame** (GBC) — Homebrew Hub open-source GBC release
- **2048 Pocket** (GB) — Open-source GB homebrew release (`gbdev/database`)
- **Classic Kong Complete** (SNES) — BubbleZap Games (Public Domain / Freeware)
- **Super Boss Gaiden** (SNES) — Open-source SNES homebrew release
- **Fix-It Felix Jr.** (MD) — Airwalk Studios / Mega Drive freeware homebrew
- **Miniplanets** (MD) — Mega Drive freeware homebrew (`retrobrews/md-games`)
- **Gridlee** (Arcade, 1982) — Videa, Inc. (Officially authorized freeware via MAMEdev.org)
- **Robby Roto** (Arcade, 1981) — Bally/Midway / Jamie Fenton (Officially authorized freeware via MAMEdev.org)

## Verification ROM Sources (100% Legal Freeware / Open-Source / Public Domain)

All ROMs used in `scripts/batch-verify-roms.py` are strictly legally freely distributable homebrews, public-domain releases, or officially authorized freeware:
- [retrobrews](https://github.com/retrobrews) (`nes-games`, `gba-games`, `gbc-games`, `snes-games`, `md-games`, `sms-games`)
- [Homebrew Hub / gbdev/database](https://github.com/gbdev/database) (GB / GBC open-source homebrews)
- [gbadev-org/games](https://github.com/gbadev-org/games) (GBA open-source homebrews)
- [PeterLemon/SNES](https://github.com/PeterLemon/SNES) (Public-domain SNES hardware demos & tests)
- [MAMEdev Official Free ROMs](https://www.mamedev.org/roms/) (Exidy / Videa / Bally Midway officially authorized freeware arcade ROMs)
- [Internet Archive — RetroPie Homebrew Collection](https://archive.org/details/retro-pie-homebrew-collection) (Public-domain multi-system homebrew collection)

**No copyrighted commercial ROMs or proprietary BIOS dumps are distributed in this repository.**
