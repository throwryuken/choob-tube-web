# Page PIN gate: skin spec (matches v0.1.1 `renderGate`, app.js:93–100)
Mockups: `mockups/pin-signin-desktop.png` (1440×900), `mockups/pin-signin-phone.png` (390×844), and the states in `pin-signin-states-desktop.png` / `pin-signin-states-phone.png`. CSS: `tokens-web.css` §8 and §10.

- **Layout:** `.ctw-auth` centres a card, `.ctw-auth-card`, max 440px. On ≥600 it has a surface background, 1px line border, 12 radius, padding 40/40/32 and shadow-2. On phone there's no card, just 16px gutters. App chrome is hidden (`body.is-locked` already does this).
- **Logo:** the lockup at 216×60 (`assets/ct_logo_lockup@4x.png`), no drop-shadow. This replaces the wordmark SVG plus filter at app.js:96 and app.css `.gate .logo`.
- **Title:** "Enter the page PIN", Inter 700 24/32. Below it the existing note, 14 muted.
- **PIN cells:** 6 boxes. Desktop 50×60 with a 10px gap (350px total); phone 48×56 with an 8px gap. Background surface-2, 1.5px `#626A7D` border (3.11–3.63:1), radius 8.
  - Filled cells show a 12px phosphor dot. The active cell gets a phosphor border, the focus ring and a 2×24 caret.
  - Cells 5–6 are dashed until typed, because the PIN can be 4–6 digits and the length isn't knowable from the hash. Open is enabled from 4 digits.
  - Markup option, keeping the current logic: one `<input inputmode=numeric autocomplete=one-time-code maxlength=6>`, visually hidden, with the cells drawn from its value.
- **States:**
  - **Error** (401 or hash miss): all cells and dots `#FF8A73`, a 240ms shake, message "Wrong PIN" in error colour with the `error` icon.
  - **Loading** (the PBKDF2 check or relay call): primary button keeps its width, 20px spinner in `#021216` plus "Checking…", input read-only.
  - **Locked out** (relay 429): cells disabled (`#1A1D25` with line border), button disabled, amber message with the `lock_clock` icon, using the existing copy "Too many tries. Wait 15 minutes and try again."
  - Messages go in a `role=status aria-live=polite` line, 13/18.
- **Button:** the single primary button "Open" in `ct-actions` (max 360, centred).
- The same cell component can replace the device-PIN field on setup (app.js:383).
