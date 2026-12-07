# NOTES (resume point)
State 2026-12-07 ~8:25 AM MT: v0.1.1 page PIN + local relay. Cloudflare paid Worker / second account scrapped ($0). No deploy to valleydesigns. No Worker /v1/gate.

## How Jacob uses it
- On throwryukenPC, with the relay running: open http://127.0.0.1:8766/ and enter the page PIN.
- One-line start (from the relay folder): `pyw -3 choob_tube_relay.pyw`
- Fallback: `pythonw choob_tube_relay.pyw`
- Install dir: `C:\Users\jacob\OneDrive\Desktop\created apps\CHOOB TUBE Web\relay\`
- Pages URL still works as a shell: after the client PIN, set backend to http://127.0.0.1:8766 and the same page PIN. The PC must be on.
- The page PIN is in `/workspace/choob-tube-data/page-pin.txt` (gitignored). It is not in the repo.

## Caveat
The Pages hash gate is casual only (public repo, short PIN). The relay's server-side check is the real lock.

## Not done / later
- Art Director desktop polish.
- Real-stream test through the PC relay (run once the installer has been applied on throwryukenPC).
- Pending PC copies of CHOOB TUBE APKs if time allows.
