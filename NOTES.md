# NOTES (resume point)
State 2026-12-07 ~8:40 AM MT: v0.1.2 tagged (art polish + relay install + real-stream test).

## Relay on throwryukenPC
- Installed at `C:\\Users\\jacob\\OneDrive\\Desktop\\created apps\\CHOOB TUBE Web\\relay\\`
- Startup shortcut: `CHOOB TUBE Web Relay.lnk` in the Windows Startup folder.
- First start failed on a UTF-8 BOM in config.json (PowerShell Set-Content). Fixed (utf-8-sig). Relay is up on 127.0.0.1:8766.
- Open on the PC: http://127.0.0.1:8766/
- One-line start (from the relay folder): `pyw -3 choob_tube_relay.pyw`
- Fallback: `pythonw choob_tube_relay.pyw`
- Real-stream test (2026-12-07 8:29 AM MT), counts only:
  - playlist: status=200 bytes=34101318 ms=2871
  - live: status=200 content-type=video/mp4 bytes=65536 ms=1233
  - VOD: status=206 content-type=video/mp4 bytes=65536 ms=680
- Playlist 403 on the first try was the Python-urllib User-Agent; the relay now always uses a browser UA upstream. Stream hosts are allowlisted via `stream_base_url` in the DPAPI secrets (the playlist host and the stream host are different).
- The PC must be on for playback. Pages can use http://127.0.0.1:8766 as the backend from Chrome on that same PC.

## Art Director polish (v0.1.2)
All 21 numbered fixes in art-pass/fixes.md applied (tokens-web.css + app.js/html). Smoke: 82/84 then a focused retest of the 2 favorites checks (they failed because a leftover backend favorite made the first star a toggle-off). After clicking an unfilled star, 5/5 isolation checks pass. Virtualized lists still reach the last item (15k movies, 1084 shows, 6995 channels, guide).

## Not done
- Art Director's optional follow-up after she reviews the new shots.
- Copying the v0.1.2 site files onto the already-running PC relay (the running copy is v0.1.1 UI plus the relay fixes). Re-copy `relay/site/` if Jacob should see the polish at 127.0.0.1:8766 without a reinstall.
- Pending PC copies of CHOOB TUBE APKs v0.4.4 / v0.4.5 / v0.5.0 if time remains.
