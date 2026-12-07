# Changelog
## v0.1.2 (2026-12-07)
- Art Director polish: scanlines off the UI, lockup 144×40 (diamond under 400px), bottom nav below 1024 / top pills at 1024+, content capped at 1600px with channel card grids, labelled ±30 buttons, 44px seek bar with a ring on the knob, short monograms, field borders #626A7D, 12px guide times, styled empty states, nav and source pill hidden on setup, Material-style icons, PIN gate cells with error / loading / lockout states.
- Local relay: browser User-Agent upstream (providers were returning 403 to Python-urllib), extra allowed hosts from secrets (`stream_base_url`), UTF-8 BOM-safe config on Windows, file logging, installer skips self-copy, optional local playlist file.
- Smoke: click an unfilled star so a leftover backend favorite is not toggled off.
## v0.1.1 (2026-12-07)
- Page-access PIN gate (Channel 62 skin) before setup. Repo holds only a salted PBKDF2-SHA256 hash; the PIN is remembered in localStorage. Smoke tests use a fake PIN and a hash override.
- Local Python relay (`relay/`) for throwryukenPC: server-side PIN with a 5-try / 15-minute lockout, playlist/guide/stream proxy (HLS rewrite, Range, CORS + Private-Network-Access), serves the app at http://127.0.0.1:8766/. Secrets stay in a local file (DPAPI on Windows). Logs never include URLs.
- `install-relay.ps1` copies the relay to the desktop created-apps folder, adds a Startup shortcut, and starts it.
- No Worker /v1/gate and no Cloudflare deploy (Jacob: $0, stay off the Valley Designs account).
## v0.1.0 (2026-12-07)
- First web build: setup (backend+PIN or own playlist), Home, Guide, On Demand, Sports, Favorites, Search; source pill/refresh/gear on every tab.
- Parse worker for M3U + XMLTV (streamed), IndexedDB cache, virtualized lists and guide grid; every list reaches its last item.
- Player: hls.js / mpegts.js / native, ±30 s, click/drag seek, keyboard + wheel, fullscreen, mute, resume for VOD.
- Per-source favorites; default source syncs with the backend list.
- Backend (choob-tube repo, c9b911b): additive `/v1/proxy/list` and `/v1/proxy/stream`, off unless `PROXY_ENABLED=1`; **not deployed**.
- Smoke test: 81/81 on the synthetic stack.
