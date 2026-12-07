# CHOOB TUBE WEB: desktop direction v1.0 (Art Director, 2026-12-07)
Skin: Channel 62 Phosphor, tokens v2.0 + `tokens-web.css` (load tokens.css → app.css → tokens-web.css). Reviewed against build v0.1.1 (`477e1d3`); `relay/site/` is byte-identical, so everything here applies to both. CSS/markup/class only; items marked **(Forge: app.js value)** are config numbers in existing calls, Forge's call.

## 1. Breakpoints and content width
| Band | Viewport px (pre-zoom) | Nav | Gutter | Lists |
|---|---|---|---|---|
| xs | <600 | bottom nav | 16 | 1-col rows 72 |
| sm | 600–1023 | bottom nav | 24 | 1-col rows, content max 720 |
| md | 1024–1279 | top nav, labels only | 32 | card grids |
| lg | ≥1280 | top nav, icon + label | 32 | card grids, content max 1600 |

The zoom stays as is: 1.5× at ≥2400 and 2× at ≥3400 (app.css:135–140). Max content `--ctw-max: 1600px` (CSS px, after zoom), centred; top bar and status line align to the same column. **Guide is the only full-bleed screen.**

| Viewport | Zoom | CSS width | Content (CSS) | Content (device px) | Side margin (device) |
|---|---|---|---|---|---|
| 1280 | 1× | 1280 | 1216 | 1216 | 32 |
| 1920 | 1× | 1920 | 1600 | 1600 | 160 |
| 2400 | 1.5× | 1600 | 1536 | 2304 | 48 |
| 2560 | 1.5× | 1707 | 1600 | 2400 | 80 |
| 3840 | 2× | 1920 | 1600 | 3200 | 320 |

## 2. Navigation: top nav on desktop, no rail (decided)
- **<1024: bottom nav**, 64px + safe area. Inter 600 12/16, sentence case, icon 24. Active: phosphor + glow + 3×24px top bar. **<380px: only the active label shows**; the others are visually hidden but still read by screen readers (style guide §6).
- **≥1024: top nav** in a 64px bar. Lockup 144×40 → 24px gap → tabs → right cluster (source pill, refresh, settings at 48px).
  - Tabs are 44px pills, padding 0 14, Inter 600 14/20, `white-space:nowrap; flex:none`. Inactive `#A0A8B8`; hover `#E8EAF0` on surface-2; active phosphor-tint background, phosphor text, and a 2px phosphor underline on the bar's bottom edge.
  - 1024–1279: icons hidden, padding 0 12, pill max 140px. ≥1280: 20px icon plus label.
  - Measured in Chrome: at 1024 the tabs end at x=677 and the controls start at 782, so 104px spare. At 1280 there's 168px spare. **ON DEMAND is one line at every width** (it wrapped because `.tab{flex:1}` let it shrink to min-content; app.css:19/22).
- Why no rail: the guide time axis and card grids want the width; a horizontal top nav is the web convention for 6 sections; and the Tab key order stays logical.
- Not signed in (gate/setup): hide tabs, pill, refresh and gear.

## 3. Grid density (cols = floor((W+gap)/(min+gap)); cell = (W−(cols−1)·gap)/cols)
| Surface | Min cell | Height / ratio | Gap | 1216 (1280) | 1600 (1920, 4K) | Phone 328 (360) |
|---|---|---|---|---|---|---|
| Channel list (Home, Sports rest, Favorites, Search) | 400 | 88 fixed | 16 | 2 × 600 | 3 × 522.67 | 1-col rows 72 |
| Sports live-now event cards | 320 | 120 fixed | 16 | 3 × 394.67 | 4 × 388 | 1-col rows |
| On Demand posters | 176 (phone 140) | 2:3 + 52 text | 16 (phone 12) | 6 × 189.33 | 8 × 186 | 2 × 158 |
| Home Favorites rail | 296 × 88 fixed | scroll-snap | 16 | 4 visible | 5 visible | 1.1 visible |

- **Channel list decision: card grid** (not a capped single list). Each card has a 1px line border, 12 radius, surface background, padding 0 8 0 16:
  - number (mono 13, 32 wide), then a 64×48 logo tile, then title 16/600 and now-playing 14 muted, then a full-width 3px progress bar, then the 48px star.
  - **(Forge: app.js value)** at ≥1024 call vlist with `grid:{minW:400,gap:16,pad:32,ratio:0,extra:88}` and add class `ctw-cards` to `#sc`. Calls are at app.js:304, 350, 356, 372. For Sports use minW 320, extra 120 and class `ctw-events`. On Demand (334): `minW: innerWidth<600?140:176, gap: innerWidth<1024?12:16, pad: gutter`.
- Phone rows: hide the channel number below 600, tile 48×36. At 360 the title gets 224px instead of 148 (checked in render: "ESPN+ 00: Spurs vs Bulls" fits).
- Fallback art: never a 2-letter monogram. Channel tiles show the first word of the name, uppercase mono 13, up to 6 characters (ESPN+, NEWS, CINEMA). Posters show the title (Inter 600 15/20, 3 lines, bottom-left 12 inset) plus a 40px `movie`/`tv` glyph in phosphor-deep, which is decorative. **(Forge: app.js:264 `monogram`)**
- Rail: when there are fewer favourites than visible slots, append the dashed card `.ctw-rail-hint` "Star a channel to pin it here".
- Guide: channel column 240 at ≥1024. Past programmes get class `is-past` (bg background, muted title). Cell times 12px.

## 4. Interaction states (CSS in tokens-web.css §5)
- **Hover** (only inside `@media (hover:hover) and (pointer:fine)`), 120ms:
  - Rows and cards: background → surface-2 `#1A1D25`, border → phosphor-deep `#0B6E80`.
  - Buttons: primary `#65ECF4`, secondary phosphor-tint, ghost and icon buttons surface-2.
  - Chips: border phosphor-deep. An unstarred star turns amber.
- **Focus-visible: ONE ring everywhere**, `--ct-focus-ring` (2px `#0A0B0F` gap, 2px `#3EE6F0` ring, 16px glow), plus `outline:2px solid transparent` for Windows high-contrast mode. `:focus:not(:focus-visible)` shows no ring.
- **Active:** buttons scale .97; primary goes to `#22BFCB` with no glow; rows, cards and icon buttons get phosphor-tint `#183138`; tiles scale .98.
- **Disabled:** background `#1A1D25`, text `#7D8698`, `cursor:not-allowed`, no transform.
- **Hit areas:** 44px minimum with a mouse. Chips and the pill keep their 36px visuals and get a pseudo-element extended to 48px.

## 5. Player (mouse + keyboard). Mockups `mockups/player-1280.png`, `player-1280-keys.png`
- **Top:** 120px scrim. Back `arrow_back` 48px, title Inter 700 24/32 (desktop), subtitle 14/20 `#D5DAE3`, favourite star on the right (amber when on). The title over the video's top-left is intended; the scrim keeps it at ≥7.72:1.
- **Centre transport** (kept centred, per Jacob's ask): ±30 at 56px, play at 72px, 40px gaps.
  - ±30 buttons: background `rgba(10,11,15,.88)`, 1.5px phosphor-deep border, text-colour icon. Hover gives a phosphor border and icon.
  - **Labels:** a 40px `replay` arc (mirrored for forward) with **"30" in Inter 700 12px** centred inside, markup `<span class="ctw-n30" aria-hidden="true">30</span>`. Keep `aria-label="Back 30 seconds"` and the tooltip "Back 30 s · J".
- **Bottom** (gutter padding, 32px top padding over the 240px scrim):
  - Seek bar: full width, 44px hit area, 4px track (6px on hover or focus), fill phosphor, buffered phosphor-deep, knob 14px (scales to 16 on hover). **On keyboard focus the ring goes on the knob, which grows to 18px; never a box around the bar.** The time bubble above the pointer is mono 12.
  - Row (48px): time mono 14 on the left; on the right, mute 48 → volume slider 96px (4px track, 14px knob) → fullscreen 48. Hide the slider below 600.
- **Shortcuts** (all already in the build, app.js keydown handler):

| Key | Action |
|---|---|
| Space / K | play-pause |
| ← / → | −/+10 s |
| J / L | −/+30 s |
| ↑ / ↓ / wheel | volume ±5% |
| M | mute |
| F / double-click | fullscreen |
| Esc | exit fullscreen, then close |

  Proposed, needs code: `?` opens the shortcut panel shown in `player-1280-keys.png`.
- **Auto-hide:** 3500ms after the last pointer move or key while playing, 200ms fade, `cursor:none`. Never while paused or dragging. CSS keeps the overlay up while any control has `:focus-visible` or the pointer is over `.pbot`. The HUD shows for 900ms.
