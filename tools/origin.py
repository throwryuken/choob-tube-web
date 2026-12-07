#!/usr/bin/env python3
"""Local fake provider for tests: serves test/fixtures-out with CORS and Range (stand-in for the IPTV origin)."""
import http.server, os, sys, re
ROOT = sys.argv[1]; PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 18791
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def log_message(s, *a): pass
    def end_headers(s): s.send_header("access-control-allow-origin", "*"); super().end_headers()
    def send_head(s):
        s.path = s.path.split("?")[0]
        rng = s.headers.get("range"); p = s.translate_path(s.path)
        if not rng or not os.path.isfile(p): return super().send_head()
        m = re.match(r"bytes=(\d+)-(\d*)", rng); size = os.path.getsize(p); a = int(m.group(1)); b = int(m.group(2) or size - 1)
        f = open(p, "rb"); f.seek(a); s.send_response(206); s.send_header("content-type", s.guess_type(p)); s.send_header("content-range", f"bytes {a}-{b}/{size}"); s.send_header("content-length", str(b - a + 1)); s.end_headers()
        import io; data = f.read(b - a + 1); f.close(); return io.BytesIO(data)
http.server.ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
