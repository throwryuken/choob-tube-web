# Changelog
## v0.2.2 (2026-12-07)
- Search: a 4-digit year (1900–2099) matches movies whose parsed title year equals it (the same parser as the Year sort; the year is often only in `(1996)` and was being stripped out of the title). Those year hits are listed title A–Z, then any normal text matches. The results header always shows the full query and the movie count (`Results for “1996” · N movies`).
- Search runs in the parse worker with a sequence number so a slower, older reply can never replace a newer query. The debounce reads the live input when it fires (not a stale closure). There is no typo-correction that would turn 1996 into 199 (that was the Android “Showing results for ‘199’” bug).
## v0.2.1 (2026-12-07)
- On Demand bar on phones (344–430px): the sort control is icon-only (aria-label kept) and Movies/Shows counts use a compact form (15k, 1.1k), so the Shows chip is no longer clipped by the right-edge fade.
## v0.2.0 (2026-12-07)
- Sort for On Demand (Movies and Shows, each remembered separately): Recently added (playlist order), Title A–Z / Z–A, Year newest / oldest, Genre / category, and Rating only when the playlist carries one. Orders are built over the whole catalog in the parse worker and stored in the IndexedDB catalog record; the page only indexes into them. Older caches get the index built once on open. Choice is saved in `ctw.vodsort` with a version key and falls back to Recently added when invalid.
- Fast scroll: a draggable thumb on every virtual list (Home, Guide, On Demand, Sports, Favorites, Search), mouse and touch, with a bubble (letter, year, genre or position, matching the sort). Wheel and touch scrolling stay as they were. PageUp / PageDown / Home / End scroll the current list. No timers.
- Smoke: 238 checks. New: full-catalog sort order for every option, End reaches the last item per sort, thumb drag (mouse at 360 and 1280, touch at 360 and 390), bubble text, keyboard paging, persistence and fallback, and a sort chip fit check at 344 to 1440. Fixtures now vary title letters, genres and years (some titles have no year).
## v0.1.3 (2026-12-07)
- Art Director leftovers from the v0.1.2 pass: Favorites rail hint is "Star a channel to pin it here", and only when there are fewer favorites than visible slots. Gate error message has 8px above the PIN cells and 16px below to Open. Phone Favorites rail and chips get a 24px right-edge fade to the background; rail cards are 240px so the next card peeks (~88px at 360). Sports live-now uses 320×120 event cards (4 columns at 1600). PIN cells shrink to 44×56 with a 6px gap under 360px.
- Icons are Material Symbols Rounded (FILL 0, wght 300), bundled as a 23 KB local woff2 subset — no CDN. Play/pause fill when active; official `replay_30` / `forward_30` glyphs replace the custom 30 overlay.
- Smoke adds 390, 344, 384, 690, 884 and 1440 widths, plus gate-error shots at 360 and 1280 and a seek-knob keyboard-focus shot.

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
