# Design System — PokoBoy（啵咔小子）

## Visual Direction

**Pocket Precision (Industrial Handheld Craft — Analogue Pocket × Famicom × Dieter Rams)**
- **Unified Dual-Theme Identity across Shell & Play**:
  - **Light Mode (Famicom Warm Ceramic)**: Warm matte ceramic body (`#EFECE6` → `#E2DFD5`), recessed milled control cavities (`#CBC7BC` → `#DFDBD3`), deep obsidian glass screen lens (`#191A20` → `#0E0F12`) with glowing emerald `POWER` LED & silkscreen `POKOBOY · <SYS>` lens badge, satin-charcoal sculpted 3D cross D-pad with milled traction ridges, glossy-satin domed Famicom crimson `B`/`A` caps (`#EA574B` → `#C8372D` → `#8A1C16`), angled tactile rubber `SELECT`/`START` lozenges, and diagonal machined speaker grille.
  - **Dark Mode (Anodized Obsidian Pocket)**: Bead-blasted anodized graphite chassis (`#1E2027` → `#131419`), deeply recessed dark cavities (`#0D0E12`), crisp top rim catch-lights, illuminated Famicom crimson `B`/`A` domes, and matching obsidian-grouped Quick Pause Sheet with live game thumbnail.

## Tokens

| Role | Light (Famicom Ceramic) | Dark (Anodized Obsidian) | Usage |
|---|---|---|---|
| Canvas / Chassis Top | `#EFECE6` | `#1E2027` | Home background & handheld body top |
| Chassis Bottom | `#E2DFD5` | `#131419` | Sculpted vertical body depth |
| Surface / Card | `#FFFFFF` | `#18181D` | Grouped history list & pause sheet cards |
| Recessed Well | `#CBC7BC` | `#0D0E12` | Milled D-pad dish & B/A stadium cavity |
| Screen Lens | `#191A20` → `#0E0F12` | `#191A20` → `#0E0F12` | Obsidian glass lens surround |
| Accent | `#C8372D` | `#E05247` | Primary CTAs, domed A/B hardware buttons, active press illumination |
| Power LED / Auto-save | `#38D68A` | `#38D68A` | Lens power indicator & auto-save status dot |

## Platform Rules

- **iOS**: Large Title header, top-right scan pill (hidden on empty state to keep 1 primary CTA), inset grouped rows, 44×44pt minimum targets, GPU-composited Retina 3× `CALayer` handheld deck responding live to `UITraitUserInterfaceStyle`.
- **Android**: Unified Top App Bar with the Scan pill matching iOS (no bottom FAB colliding with 3-button navigation bars), 48×48dp minimum targets, `rootWindowInsets` system-bar awareness for both the handheld deck and bottom pause sheet, native Kotlin `Canvas` sculpted handheld deck mirroring Light/Dark `uiMode`, and Predictive Back routed to Quick Pause Sheet during play.
- **Unified Default Deck & In-Game Layout Switcher**: All 7 consoles default to a single symmetric **4-Button Diamond (`X/Y` satin obsidian + `A/B` crimson) + Machined `L/R` Shoulders** layout for uniform muscle memory; the Pause Sheet (`QuickPauseSheet`) lets players switch live between `4 键`, `自动` (classic per-console), `2 键`, and `6 键`.
- **First-Launch Starter Experience**: Bundled 12-game open-source/freeware starter pack populates the History list with crisp rendered pixel thumbnails (with hairline border framing for bright backgrounds) so players can tap and play offline immediately; deleting all games reveals a clean restore link.
- **Bilingual i18n (`zh-CN` / `en`)**: Automatic system-locale detection + instant switcher (`Auto` / `中文` / `EN`) in Quick Pause Sheet, propagating live to both RN UI and native iOS UIKit / Android Canvas gamepad utility pills & edit banners.
- **Orientation**: Portrait uses Pocket Console silhouette (glass lens + compact utility strip + sculpted thumb deck + bottom-center angled `SELECT`/`START` + speaker grille); Landscape uses Pro Wide Handheld silhouette (full-height centered glass lens with ≥10pt clear gap before side grips, 0% pixel occlusion).
