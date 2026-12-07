# CHOOB TUBE WEB v0.1.1: polish fixes (Art Director, 2026-12-07)
**Sample: 26 shots (25 unique; setup-1280 = hosted-setup-1280 byte-identical) + docs app.css/app.js/index.html at `477e1d3`.** `relay/site/` app.css and app.js are identical, so apply each fix to both. Most fixes are already written in `tokens-web.css`; add it after app.css (index.html:12).

## A. Numbered fixes
1. **Scanlines over the whole UI**, against style guide §4. app.css:9 `#app::after` (opacity .35) stripes text and buttons (Sign in measured (57,212,221) against (62,230,240)). Fix: `#app::after{content:none}` and `#app{background:var(--ct-vignette),var(--ct-bg)}`.
2. **Wrong logo:** wordmark-only SVG plus drop-shadow (index.html:17, app.css:11, app.js:96). Fix: `<img class="logo" src="assets/ct_logo_lockup@3x.png" width="144" height="40" alt="CHOOB TUBE">`, `filter:none`. Below 400px use `ct_logo_diamond@2x.png` at 40×40. Gate: lockup @4x at 216×60. Files are in `art-pass/assets/`.
3. **ON DEMAND wraps** (app.css:19/22, `.tab{flex:1}`). Fix: `white-space:nowrap; flex:none`, Inter 600 14/20 sentence case, 44px pills, padding 0 14. Top nav from 1024 (app.css:25 `1000px` → `1024px`); 1024–1279 labels only.
4. **Bottom nav 11px mono** (app.css:19) → Inter 600 12/16. Below 380px, visually hide the inactive labels (not `display:none`).
5. **Edge-to-edge content at 1920 and 4K:** `#view{max-width:calc(1600px + 2*32px);margin-inline:auto}`; Guide stays full-bleed via `:has(> .guide)`. Top bar and status padding `max(32px, (100% − 1600px)/2)`.
6. **Channel list dead gap:** card grid at ≥1024 (desktop-direction §3). **(Forge: app.js:304/350/356/372 → `grid:{minW:400,gap:16,pad:32,ratio:0,extra:88}` plus class `ctw-cards` on #sc.)**
7. **Phone truncation at 360:** hide `.rno` below 600, tile 48×36. The title gets 224px instead of 148.
8. **Monogram tiles** (app.js:264) → first word, uppercase, max 6 characters, mono 13. Posters: title in the art plus a 40px glyph in phosphor-deep.
9. **±30 buttons unlabelled and inconsistent.** It's the same CSS (app.css:115, `rgba(10,11,15,.55)`) over different video. Fix: background `rgba(10,11,15,.88)`, border 1.5px `#0B6E80`, 40px `replay` arc with `<span class="ctw-n30" aria-hidden="true">30</span>` (Inter 700 12), forward mirrored. Icons are set at app.js:510; buttons are at index.html:35/37.
10. **Seek bar rectangle focus and 28px hit area** (app.css:121–127). Fix: 44px tall, track `top:20px`, knob 14px, `.bar:focus-visible{box-shadow:none}` and `.bar:focus-visible .knob{transform:scale(1.29);box-shadow:var(--ct-focus-ring)}`.
11. **`.ptop` min-height 100 → 120** (app.css:110), per the spec scrim.
12. **Volume `accent-color` native slider** (app.css:130) → token-styled track and thumb, 96px wide, 44px tall. One style binding: `pVol.style.setProperty('--ctw-vol', vol*100+'%')`.
13. **`.gp small` 11px → 12px** (app.css:78). Desktop guide channel column 200 → 240.
14. **Field borders** `#2A2F3A` (1.47:1) → `#626A7D` (app.css:83, 94).
15. **Status line** (app.css:27): phosphor → muted, one line with ellipsis (it wrapped to 2 lines at 360).
16. **Empty states** (app.js:286): add a 96px phosphor icon with scanlines (`.ctw-empty-art`), heading 18/600, body 14 muted. Errors use `.empty.is-error`.
17. **Nav and pill shown before setup** (setup-1280 shot): hide via `#app:has(.setup,.gate)` (tokens-web §10).
18. **Icons:** custom paths (app.js:7–17) → Material Symbols Rounded FILL 0 / wght 300 SVGs, names per style guide §7.
19. **Favorites rail:** cards 200 → 296×88 (app.css:63), plus `scroll-padding-inline` (without it scroll-snap hides the 32px gutter) and the dashed hint card.
20. **Hover states:** only rows and cards have any. Add the full set from tokens-web §5 (primary `#65ECF4`, rows surface-2 with a phosphor-deep border).
21. **Gate PIN screen** → `pin-signin.md` (boxed cells plus error, loading and locked-out states).

## B. Scorecard (n = 25 unique stills + source)
| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | 12px UI / 14px body | **FAIL** | Bottom nav 11px (app.css:19), guide cell time 11px (:78). Body 14, meta 13, labels 12 ✓ |
| 2 | WCAG AA contrast | **PASS text / FAIL non-text** | All text uses tokens (16.35, 8.23, 12.91, 10.74, 4.52 LIVE). Field border 1.47:1 < 3:1. ±30 icon over a white frame 3.62:1 (marginal) |
| 3 | 44px targets | **FAIL** | Seek bar 28px; chips and pill 36px. Icon buttons, star and transport 48–72 ✓ |
| 4 | One focus style | **PARTIAL** | The ring token is correct (app.css:6), but the seek bar draws a 1252×28 rectangle (player-vod-1280, -360) |
| 5 | Empty / error states | **PARTIAL** | Text-only `.empty`, no icon or action; gate error is a plain line |
| 6 | Keyboard | **PASS** | Space/K, ←/→, J/L, ↑/↓, M, F, Esc are all wired. Overlay can hide while a control has focus; fixed by the CSS `:has` rule |

**AA math for new tokens** (WCAG 2.x relative luminance; script at `work/cw.py`):

| New token | Pair | Ratio | Result |
|---|---|---|---|
| `--ctw-field-border #626A7D` | vs bg `#0A0B0F` / surface `#12141A` / surface-2 `#1A1D25` | 3.63 / 3.40 / 3.11 | PASS 3:1 |
| `--ctw-phosphor-hover #65ECF4` | on-phosphor `#021216` text on it | 13.50 | PASS |
| `--ctw-transport-bg rgba(10,11,15,.88)` | over a white frame (= `#27282C`): text `#E8EAF0` / phosphor / `#D5DAE3` | 12.24 / 9.66 / 10.49 | PASS |
| (same) | over yellow `#A6A503` / blue `#0000A5`, text | 14.14 / 16.21 | PASS |
| (old .55) | over white, icon `#E8EAF0` | 3.62 | marginal; replaced |
| hover bg = surface-2 (existing) | text / muted | 14.01 / 7.05 | PASS |
| press bg = phosphor-tint (existing) | text / muted | 11.37 / 5.72 | PASS |
| Gate amber message | `#FFB000` on surface | 10.05 | PASS |
| Gate error message | `#FF8A73` on surface | 8.01 | PASS |

Mockups for checking: `mockups/home-1920.png`, `player-1280.png`, `player-1280-keys.png`, `pin-signin-*.png`.
