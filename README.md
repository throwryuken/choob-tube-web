# CHOOB TUBE WEB

Browser version of CHOOB TUBE, v0.2.2. The Android app stays separate and untouched. One static page in `docs/<site folder>/`, served by GitHub Pages. Phone-web (360 px) up to 4K, mouse, keyboard and touch.

## Secret-free shell
The site holds no playlist links, no provider login, no PIN value, and no token. It does ship a salted hash used by the page-access PIN screen (see below). After that PIN, on first run it asks for either:
- **CHOOB TUBE backend / local relay**: a backend URL + PIN → a session token from `POST /v1/auth` or `POST /v1/gate`, or
- **My own playlist**: an M3U link (+ optional XMLTV guide link), share-flavor style.

Everything typed stays in this browser's `localStorage`; parsed playlists and guides are cached in IndexedDB.

## How it plays
Provider streams are plain http MPEG-TS, so an https page can't load them directly (mixed content + CORS). Playback goes through the **local relay** on throwryukenPC (`/v1/proxy/list` and `/v1/proxy/stream`; HLS playlists rewritten so segments also come through). Players: hls.js 1.5.20 (`.m3u8`), mpegts.js 1.8.0 (live TS), native `<video>` (MP4 VOD). There is a matching proxy in the Cloudflare Worker, but it is off and was not deployed (Jacob: $0, stay off the Valley Designs account).

## Features (parity with Android v0.5.0)
Sources with a source pill, refresh and gear on every tab · per-source favorites (no cross-source leak; the default source mirrors the backend favorites list) · guide grid with now-line (name-match fallback for channels without a tvg-id) · On Demand (movies, shows → episodes) · Sports live now · search · continue watching + VOD resume · Channel 62 skin + logo (art-pass-v1 tokens).
Lists are virtualized and reach the very last item (no page-size cap).

Refresh rule (VD no-poll): data refreshes on open when older than the backend's `refreshHours` (24 h), or with the refresh button. No `setInterval` anywhere.

## Player keys
Space/K play-pause · ←/→ 10 s · J/L 30 s · on-screen ±30 s · ↑/↓ or wheel volume · M mute · F or double-click fullscreen · click/drag the bar to seek · Esc close.



## Page PIN
The site asks for a page-access PIN before setup (Channel 62 screen). The repo stores only a salted PBKDF2 hash (`docs/<path>/gate-hash.js`); the PIN itself is not in the repo. A successful entry is remembered in this browser's `localStorage`.

This hash check runs in the visitor's browser. The repo is public, so a determined person can skip it, and a short PIN can be guessed. It is a casual gate, not the real lock.

The real lock is the **local relay** on throwryukenPC: the PIN is checked on the server, with 5 wrong tries then a 15-minute lockout per IP. Playlist, guide and stream links never leave the PC.

## Local relay (free, on throwryukenPC)
The relay is a small Python server (same idea as Media Grappler). It:
- Serves the web app at `http://127.0.0.1:8766/`
- Checks the page PIN on the server (`POST /v1/gate`)
- Proxies the playlist, the guide and the streams (HLS rewrite, Range requests, CORS + Private-Network-Access)
- Reads source links from a local secrets file on the PC only (DPAPI-encrypted on Windows)
- Never logs URLs
- Binds to 127.0.0.1 by default (`--lan` / `"lan": true` listens on all interfaces, plain HTTP)

**The PC must be on** for playback. The hosted Pages site can talk to `http://127.0.0.1:<port>` from Chrome on that same PC (loopback is allowed from https). It cannot reach `http://<LAN-IP>` from the https Pages site (mixed content). On a phone, open the relay's own address instead, with `--lan`.

### Start it
The installer adds a Startup shortcut, so it should come up with Windows. To start it by hand, from the relay folder:

```
pyw -3 choob_tube_relay.pyw
```

or:

```
pythonw choob_tube_relay.pyw
```

Then open [http://127.0.0.1:8766/](http://127.0.0.1:8766/) and enter the page PIN. No setup form: the relay is already the backend.

Installer (run once, with `-File`):

```
powershell -ExecutionPolicy Bypass -File install-relay.ps1
```

It copies itself to `C:\Users\jacob\OneDrive\Desktop\created apps\CHOOB TUBE Web\relay\`, stores secrets with DPAPI, adds the Startup shortcut, and starts the relay.

### Point the Pages site at the relay
1. Open the Pages URL below, enter the page PIN (hash check).
2. Choose "CHOOB TUBE backend", backend URL `http://127.0.0.1:8766`, and the same page PIN.
3. The PC must be on, with the relay running.

## Hosted URL
The site is at: https://throwryuken.github.io/choob-tube-web/9sb4wmqhvia9xgho9dd90eka4u94/

The folder name is also visible in this public repo, so the obscure path is not a real secret. The page PIN (casual) and the relay (the real lock) are what keep the app closed.

## Dev and tests
```
tools/dev-up.sh          # synthetic stack: fake origin :18791, site :8080, Worker (wrangler dev, proxy ON, test PIN) :8787
python3 test/smoke.py    # Playwright + Chrome at 360x780, 1280x800, 1920x1080, 3840x2160 (fake page PIN via hash override)
python3 test/gate-smoke.py
python3 test/relay-test.py   # relay against the synthetic origin (fake PIN, MP4 / TS / HLS)
tools/dev-down.sh
```
Test data is generated by `tools/gen-fixtures.py` (33k-entry M3U, 203k-programme XMLTV, a 200-channel "xxx" source, ffmpeg test media). No provider data is used. A pre-commit hook (`.githooks/pre-commit`, `git config core.hooksPath .githooks`) runs `tools/secret-scan.sh`.

## Sort and fast scroll (v0.2.2)
- On a phone (up to 430px) the sort control is the icon only (the full name stays in the `aria-label`) and the Movies/Shows counts go to a compact form, so both chips stay fully visible.
- **Sort** (On Demand, Movies and Shows): Recently added (playlist order, the default), Title A–Z / Z–A, Year newest / oldest first, Genre / category. Rating appears only if the playlist has a `rating`, `tvg-rating` or `vote_average` attribute (none of the synthetic test data does, so that path is untested against real data).
- **Year** comes from the playlist title: a trailing `(2019)` or ` 2019` is read as the year (movies also drop it from the displayed title). Movies or shows without one sort last on the year sorts and show "No year" in the bubble. **Genre** is the playlist `group-title` with a leading `Movies |` / `Series |` prefix removed; items without one sort last.
- The orders are computed once, in the parse worker, over the whole catalog (not the rendered window) and cached with the catalog in IndexedDB. Your pick is saved per kind in `localStorage` key `ctw.vodsort` (`{v:1, m, s}`); an unknown version, id or a Rating pick with no ratings falls back to Recently added.
- **Fast scroll**: drag the thumb on the right edge of any long list (mouse or touch) and a bubble shows where you are (letter, year, genre or position). Wheel, trackpad and touch scrolling are unchanged. Keyboard: PageUp, PageDown, Home, End.

## Search by year (v0.2.2)
- A query that is a 4-digit year from 1900 to 2099 matches movies whose parsed title year equals it, using the same parser as the Year sort (a trailing `(2019)` or ` 2019`). The year is stored in a year field and is no longer in the displayed title, so a text-only search would miss them.
- Those year hits are sorted title A–Z. Ordinary text matches (channels, shows, and titles that contain the digits) still appear after them.
- The results header always echoes the full query you typed. The web app does not typo-correct a year to a shorter number.
