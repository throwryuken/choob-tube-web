# Changelog
## v0.1.0 (2026-12-07)
- First web build: setup (backend+PIN or own playlist), Home, Guide, On Demand, Sports, Favorites, Search; source pill/refresh/gear on every tab.
- Parse worker for M3U + XMLTV (streamed), IndexedDB cache, virtualized lists and guide grid; every list reaches its last item.
- Player: hls.js / mpegts.js / native, ±30 s, click/drag seek, keyboard + wheel, fullscreen, mute, resume for VOD.
- Per-source favorites; default source syncs with the backend list.
- Backend (choob-tube repo, c9b911b): additive `/v1/proxy/list` and `/v1/proxy/stream`, off unless `PROXY_ENABLED=1`; **not deployed**.
- Smoke test: 81/81 on the synthetic stack.
