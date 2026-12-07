# NOTES (resume point)
State 2026-12-07 ~8:05 AM MT: v0.1.0 tagged and pushed; Pages on (main:/docs). Smoke 81/81 on the synthetic stack.

## Proxy status: written, tested locally, NOT deployed / NOT enabled
- Code: choob-tube repo commit c9b911b (`backend/src/index.js`, `backend/test/proxy.test.mjs`). Off unless the Worker var `PROXY_ENABLED=1`.
- Why not deployed: Cloudflare's CDN terms say video served via the CDN must use a paid service (Developer Platform, Stream, Images). A free-plan Worker relaying a third-party IPTV stream is a grey area, and the Worker lives on the valleydesigns account. Needs Jacob's call. Also untested: whether the provider accepts connections from Cloudflare IPs, and its connection limit.
- Free plan: 100k requests/day, 10 ms CPU/request (streaming a body through is I/O, not CPU), 50 subrequests/request. MPEG-TS live = 1 long request per play; HLS = 1 request per segment (~1,800/hour at 2 s segments), so ~55 hours of HLS a day on free.
- Without the proxy, the hosted site can only use own-source links that are https + CORS-enabled.

## Resume list
- If Jacob approves: deploy the Worker (`cd /workspace/choob-tube/backend && wrangler deploy`), then `wrangler` var PROXY_ENABLED=1 (add to wrangler.toml [vars] or dashboard), then test one real stream from the hosted page (never log the URL).
- Pending polish: Art Director pass on desktop layout; ±30 button labels; guide day-jump; team/league filters on Sports; fuzzy typo search.
