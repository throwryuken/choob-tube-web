#!/usr/bin/env python3
"""CHOOB TUBE WEB local relay.

Proxies the playlist, guide and streams for the browser app. Serves the app itself
so the page PIN is checked on this process (with a per-IP lockout), not only in JS.

Config lives next to this file and is never in the git repo:
  config.json     bind/port/lan (no secrets)
  secrets.json    page_pin, token, m3u_url, epg_url, relay_key   (Linux, mode 0600)
  secrets.dpapi   same JSON, CurrentUser-encrypted (Windows)

Never logs URLs, query strings, or secret values. Logs method, path, status, bytes, ms only.

Bind is 127.0.0.1 by default. Set lan=true or pass --lan to listen on all interfaces
(plain HTTP; only use this on a trusted network).
"""
from __future__ import annotations

import argparse, base64, hashlib, hmac, json, os, secrets, sys, threading, time, urllib.error, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urljoin, urlparse

HERE = Path(__file__).resolve().parent
VERSION = "0.1.1"
NAME = "choob-tube-relay"
MAX_WRONG = 5
LOCK_S = 15 * 60
SESS_S = 7 * 24 * 3600
CHUNK = 64 * 1024
HLS_MAX = 4 * 1024 * 1024
PASS_HEADERS = ("content-type", "content-length", "content-range", "accept-ranges", "last-modified", "etag")

_LOG_FP = None
def log(msg: str) -> None:
    # path-only messages, never URLs
    ts = time.strftime("%Y-%m-%d %H:%M:%S")
    line = f"{ts} {msg}\n"
    try:
        sys.stderr.write(line); sys.stderr.flush()
    except Exception:
        pass
    global _LOG_FP
    if _LOG_FP:
        try:
            _LOG_FP.write(line); _LOG_FP.flush()
        except Exception:
            pass

def b64u_enc(s: str) -> str:
    return base64.urlsafe_b64encode(s.encode("utf-8")).decode("ascii").rstrip("=")

def b64u_dec(s: str) -> str:
    pad = "=" * (-len(s) % 4)
    return base64.urlsafe_b64decode(s + pad).decode("utf-8")

def is_http_url(u: str) -> bool:
    try:
        p = urlparse(u)
        return p.scheme in ("http", "https") and bool(p.netloc) and len(u) < 4096
    except Exception:
        return False

# ---------- DPAPI (Windows) ----------
def _blob(data: bytes):
    import ctypes
    from ctypes import wintypes
    class DATA_BLOB(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_byte))]
    buf = ctypes.create_string_buffer(data, len(data))
    return DATA_BLOB(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_byte))), buf

def dpapi_protect(data: bytes) -> bytes:
    import ctypes
    from ctypes import wintypes
    class DATA_BLOB(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_byte))]
    in_blob, in_keep = _blob(data)
    out_blob = DATA_BLOB()
    if not ctypes.windll.crypt32.CryptProtectData(ctypes.byref(in_blob), None, None, None, None, 0, ctypes.byref(out_blob)):
        raise OSError("CryptProtectData failed")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(out_blob.pbData)
        in_keep  # keep buffer alive across the call

def dpapi_unprotect(blob: bytes) -> bytes:
    import ctypes
    from ctypes import wintypes
    class DATA_BLOB(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_byte))]
    in_blob, in_keep = _blob(blob)
    out_blob = DATA_BLOB()
    if not ctypes.windll.crypt32.CryptUnprotectData(ctypes.byref(in_blob), None, None, None, None, 0, ctypes.byref(out_blob)):
        raise OSError("CryptUnprotectData failed")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(out_blob.pbData)
        in_keep

def load_json(path: Path, default=None):
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8-sig"))

def load_secrets(here: Path) -> dict:
    dp, js = here / "secrets.dpapi", here / "secrets.json"
    if dp.exists() and sys.platform == "win32":
        return json.loads(dpapi_unprotect(dp.read_bytes()).decode("utf-8"))
    if js.exists():
        return json.loads(js.read_text(encoding="utf-8"))
    if dp.exists():
        raise SystemExit("secrets.dpapi found, but DPAPI only works on Windows")
    return {}

class Relay:
    def __init__(self, here: Path, lan: bool = False):
        self.here = here
        cfg = load_json(here / "config.json", {}) or {}
        self.bind = "0.0.0.0" if (lan or cfg.get("lan")) else (cfg.get("bind") or "127.0.0.1")
        self.port = int(cfg.get("port") or 8766)
        self.site = here / (cfg.get("site_dir") or "site")
        self.sec = load_secrets(here)
        self.lock = threading.Lock()
        self.fails: dict[str, list] = {}  # ip -> [timestamps]
        self.sessions: dict[str, float] = {}
        # restore sessions (tokens only, no pins)
        raw = load_json(here / "sessions.json", {}) or {}
        now = time.time()
        self.sessions = {k: v for k, v in raw.items() if isinstance(v, (int, float)) and v > now}
        self.state = load_json(here / "state.json", {"favorites": [], "hidden": [], "teams": [], "progress": {}, "recent": [], "rev": 0, "updatedAt": 0}) or {}

    @property
    def pin(self) -> str:
        return str(self.sec.get("page_pin") or "")

    @property
    def static_token(self) -> str:
        return str(self.sec.get("token") or "")

    @property
    def key(self) -> bytes:
        k = self.sec.get("relay_key") or ""
        return (k.encode() if isinstance(k, str) else k) or b"dev-only-not-for-prod"

    def m3u(self) -> str:
        return str(self.sec.get("m3u_url") or self.sec.get("m3u_path") or "")

    def _local_path(self, target: str):
        if not target:
            return None
        if target.startswith("file:"):
            from urllib.parse import unquote
            p = Path(unquote(urlparse(target).path))
            return p if p.is_file() else None
        p = Path(target)
        if p.is_file():
            return p
        return None


    def epg(self) -> str:
        return str(self.sec.get("epg_url") or "")

    def allowed_hosts(self) -> set[str]:
        out = set()
        urls = [self.m3u(), self.epg(), str(self.sec.get("stream_base_url") or "")]
        for extra in self.sec.get("allow_hosts") or []:
            if isinstance(extra, str) and extra:
                # hostname or URL
                if is_http_url(extra):
                    urls.append(extra)
                else:
                    out.add(extra)
        for u in urls:
            if is_http_url(u):
                out.add(urlparse(u).hostname or "")
        return {h for h in out if h}

    def sign(self, url: str) -> str:
        return hmac.new(self.key, url.encode("utf-8"), hashlib.sha256).hexdigest()[:32]

    def check_sig(self, url: str, sig: str) -> bool:
        if not sig or len(sig) != 32:
            return False
        return hmac.compare_digest(self.sign(url), sig)

    def save_sessions(self) -> None:
        tmp = self.here / "sessions.json.tmp"
        tmp.write_text(json.dumps(self.sessions), encoding="utf-8")
        tmp.replace(self.here / "sessions.json")

    def save_state(self) -> None:
        tmp = self.here / "state.json.tmp"
        tmp.write_text(json.dumps(self.state), encoding="utf-8")
        tmp.replace(self.here / "state.json")

    def locked(self, ip: str) -> bool:
        now = time.time()
        with self.lock:
            hits = [t for t in self.fails.get(ip, []) if now - t < LOCK_S]
            self.fails[ip] = hits
            return len(hits) >= MAX_WRONG

    def fail(self, ip: str) -> None:
        with self.lock:
            self.fails.setdefault(ip, []).append(time.time())

    def ok_pin(self, ip: str) -> None:
        with self.lock:
            self.fails.pop(ip, None)

    def new_session(self) -> str:
        tok = secrets.token_hex(32)
        with self.lock:
            self.sessions[tok] = time.time() + SESS_S
            self.save_sessions()
        return tok

    def valid_token(self, tok: str) -> bool:
        if not tok:
            return False
        if self.static_token and hmac.compare_digest(tok, self.static_token):
            return True
        exp = self.sessions.get(tok)
        return bool(exp and exp > time.time())


REL: Relay | None = None


def cors(handler, extra=None):
    # Reflect a specific origin when one is sent so credentialed Pages->loopback preflights work;
    # '*' is fine for a local relay talking to the public Pages origin without cookies.
    origin = handler.headers.get("Origin") or "*"
    h = {
        "access-control-allow-origin": origin,
        "access-control-allow-methods": "GET,HEAD,POST,PUT,OPTIONS",
        "access-control-allow-headers": "authorization,content-type,range",
        "access-control-expose-headers": "content-length,content-range,accept-ranges",
        "access-control-allow-private-network": "true",
        "access-control-max-age": "86400",
        "vary": "Origin",
        "cache-control": "no-store",
    }
    if extra:
        h.update(extra)
    return h


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    sys_version = ""
    server_version = f"{NAME}/{VERSION}"

    def log_message(self, fmt, *args):
        # drop the default request line (it includes the query string, which may hold tokens)
        return

    def _ip(self) -> str:
        return self.headers.get("X-Forwarded-For", "").split(",")[0].strip() or self.client_address[0]

    def _path(self) -> str:
        return (self.path.split("?", 1)[0] or "/").rstrip("/") or "/"

    def _qs(self) -> dict:
        q = self.path.split("?", 1)
        return parse_qs(q[1], keep_blank_values=True) if len(q) == 2 else {}

    def _send(self, status: int, body: bytes, headers: dict, start: float, started=False):
        if not started:
            self.send_response(status)
            for k, v in headers.items():
                if v is not None:
                    self.send_header(k, str(v))
            self.end_headers()
        if body and self.command != "HEAD":
            self.wfile.write(body)
        ms = int((time.time() - start) * 1000)
        log(f"{self.command} {self._path()} {status} {ms}ms {len(body)}B")

    def _json(self, status: int, obj: dict, start: float):
        raw = json.dumps(obj).encode("utf-8")
        h = cors(self, {"content-type": "application/json; charset=utf-8", "content-length": str(len(raw))})
        self._send(status, raw, h, start)

    def _err(self, status: int, msg: str, start: float):
        self._json(status, {"error": msg}, start)

    def _read_json(self) -> dict:
        n = int(self.headers.get("content-length") or 0)
        if n > 64 * 1024:
            raise ValueError("body too large")
        raw = self.rfile.read(n) if n else b""
        return json.loads(raw.decode("utf-8") or "{}")

    def _auth(self) -> str | None:
        h = self.headers.get("authorization") or ""
        m = h.split()
        tok = m[1].strip() if len(m) == 2 and m[0].lower() == "bearer" else ""
        if not tok:
            tok = (self._qs().get("t") or [""])[0]
        if not tok:
            # cookie fallback for same-origin app
            for part in (self.headers.get("cookie") or "").split(";"):
                k, _, v = part.strip().partition("=")
                if k == "ctw_session":
                    tok = v
        return tok if REL.valid_token(tok) else None

    def do_OPTIONS(self):
        start = time.time()
        self._send(204, b"", cors(self), start)

    def do_HEAD(self):
        self.do_GET()

    def do_PUT(self):
        self.do_POST()

    def do_POST(self):
        start = time.time()
        path = self._path()
        if path == "/v1/gate" or path == "/v1/auth":
            return self._gate(start)
        if path == "/v1/state":
            if not self._auth():
                return self._err(401, "sign in first", start)
            try:
                upd = self._read_json()
            except Exception:
                return self._err(400, "bad JSON", start)
            st = REL.state
            for k in ("favorites", "hidden", "teams"):
                if isinstance(upd.get(k), list):
                    st[k] = [str(x) for x in upd[k] if isinstance(x, str)][:2000]
            st["rev"] = int(st.get("rev") or 0) + 1
            st["updatedAt"] = int(time.time() * 1000)
            REL.state = st
            REL.save_state()
            return self._json(200, {"changed": True, **st}, start)
        return self._err(404, "not found", start)

    def _gate(self, start: float):
        ip = self._ip()
        if not REL.pin:
            return self._err(503, "relay is not configured", start)
        if REL.locked(ip):
            return self._err(429, "too many attempts, wait 15 minutes", start)
        try:
            body = self._read_json()
        except Exception:
            return self._err(400, "bad JSON", start)
        pin = str(body.get("pin") or "")
        if not pin or not hmac.compare_digest(pin, REL.pin):
            REL.fail(ip)
            return self._err(401, "wrong PIN", start)
        REL.ok_pin(ip)
        tok = REL.new_session()
        extra = {"set-cookie": f"ctw_session={tok}; Path=/; Max-Age={SESS_S}; SameSite=Lax; HttpOnly"}
        raw = json.dumps({"token": tok, "device": {"name": str(body.get("device") or "Web browser")[:60], "id": "relay"}}).encode()
        h = cors(self, {"content-type": "application/json; charset=utf-8", "content-length": str(len(raw)), **extra})
        self._send(200, raw, h, start)

    def do_GET(self):
        start = time.time()
        path = self._path()
        if path in ("/v1/health", "/health"):
            return self._json(200, {"ok": True, "service": NAME, "version": VERSION, "bind": REL.bind, "lan": REL.bind != "127.0.0.1"}, start)
        if path.startswith("/v1/"):
            return self._api_get(path, start)
        return self._static(path, start)

    def _api_get(self, path, start):
        if path == "/v1/me":
            if not self._auth():
                return self._err(401, "sign in first", start)
            return self._json(200, {"device": {"name": "relay"}}, start)
        if path == "/v1/config":
            if not self._auth():
                return self._err(401, "sign in first", start)
            # never hand the real playlist/guide links to the browser
            return self._json(200, {"m3uUrl": "", "epgUrl": "", "refreshHours": 24, "updatedAt": int(time.time() * 1000), "proxy": True}, start)
        if path == "/v1/state":
            if not self._auth():
                return self._err(401, "sign in first", start)
            st = REL.state
            return self._json(200, {"changed": True, **st}, start)
        if path == "/v1/proxy/list":
            return self._proxy_list(start)
        if path == "/v1/proxy/stream":
            return self._proxy_stream(start)
        return self._err(404, "not found", start)

    def _proxy_list(self, start):
        if not self._auth():
            return self._err(401, "sign in first", start)
        which = (self._qs().get("which") or [""])[0]
        target = REL.epg() if which == "epg" else REL.m3u() if which == "m3u" else ""
        if not target:
            return self._err(404, "not configured", start)
        local = REL._local_path(target)
        if local:
            return self._send_local(local, start)
        return self._upstream(target, start, rewrite_hls=False)

    def _send_local(self, path: Path, start: float):
        data = path.read_bytes()
        ext = path.suffix.lower()
        ct = "application/xml; charset=utf-8" if ext in (".xml", ".gz") else "audio/x-mpegurl; charset=utf-8"
        h = cors(self, {"content-type": ct, "content-length": str(len(data))})
        self._send(200, data, h, start)

    def _proxy_stream(self, start):
        if not self._auth():
            return self._err(401, "sign in first", start)
        qs = self._qs()
        try:
            target = b64u_dec((qs.get("u") or [""])[0])
        except Exception:
            return self._err(400, "bad u", start)
        if not is_http_url(target):
            return self._err(400, "bad u", start)
        host = urlparse(target).hostname or ""
        sig = (qs.get("s") or [""])[0]
        if host not in REL.allowed_hosts() and not REL.check_sig(target, sig):
            return self._err(403, "host not allowed", start)
        return self._upstream(target, start, rewrite_hls=True, tok=(qs.get("t") or [""])[0])

    def _upstream(self, target: str, start: float, rewrite_hls: bool, tok: str = ""):
        # Always use a browser UA upstream. Do not forward Python-urllib / test client UAs (providers reject them).
        headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"}
        rng = self.headers.get("range")
        if rng:
            headers["Range"] = rng
        req = urllib.request.Request(target, headers=headers, method="GET")
        try:
            up = urllib.request.urlopen(req, timeout=60)
        except urllib.error.HTTPError as e:
            up = e
        except Exception:
            return self._err(502, "upstream error", start)
        try:
            status = getattr(up, "status", None) or up.getcode()
            if status >= 400 and not (400 <= status < 600 and up is not None):
                return self._err(502, f"upstream {status}", start)
            ct = (up.headers.get("content-type") or "").lower()
            final = up.geturl() if hasattr(up, "geturl") else target
            looks_hls = "mpegurl" in ct or urlparse(final).path.lower().endswith(".m3u8")
            if rewrite_hls and status < 400 and looks_hls:
                data = up.read(HLS_MAX + 1)
                if len(data) > HLS_MAX:
                    return self._err(502, "playlist too large", start)
                text = data.decode("utf-8", "replace")
                out_lines = []
                origin = f"http://{self.headers.get('host') or ('127.0.0.1:' + str(REL.port))}"
                # if the public host header is used, keep it
                def wrap(ref: str) -> str:
                    abs_u = urljoin(final, ref)
                    s = REL.sign(abs_u)
                    q = f"/v1/proxy/stream?u={b64u_enc(abs_u)}&s={s}"
                    if tok:
                        q += f"&t={tok}"
                    return origin + q
                for line in text.splitlines():
                    if not line.strip():
                        out_lines.append(line)
                        continue
                    if line.startswith("#"):
                        if 'URI="' in line:
                            i = line.index('URI="') + 5
                            j = line.index('"', i)
                            line = line[: i] + wrap(line[i:j]) + line[j:]
                        out_lines.append(line)
                    else:
                        out_lines.append(wrap(line.strip()))
                body = ("\n".join(out_lines) + "\n").encode("utf-8")
                h = cors(self, {"content-type": "application/vnd.apple.mpegurl", "content-length": str(len(body))})
                return self._send(200, body, h, start)
            # stream the body through; do not buffer the whole file
            out_h = cors(self)
            for k in PASS_HEADERS:
                v = up.headers.get(k)
                if v:
                    out_h[k] = v
            self.send_response(status if status != 400 else 200)
            for k, v in out_h.items():
                self.send_header(k, str(v))
            self.end_headers()
            n = 0
            if self.command != "HEAD":
                while True:
                    chunk = up.read(CHUNK)
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    n += len(chunk)
            ms = int((time.time() - start) * 1000)
            log(f"{self.command} {self._path()} {status} {ms}ms {n}B")
        finally:
            try:
                up.close()
            except Exception:
                pass

    def _static(self, path, start):
        # serve the bundled web app (secret-free shell)
        if path == "/":
            path = "/index.html"
        rel = path.lstrip("/")
        if ".." in rel.split("/"):
            return self._err(404, "not found", start)
        fp = (REL.site / rel).resolve()
        try:
            fp.relative_to(REL.site.resolve())
        except ValueError:
            return self._err(404, "not found", start)
        if not fp.is_file():
            return self._err(404, "not found", start)
        data = fp.read_bytes() if self.command != "HEAD" else b""
        size = fp.stat().st_size
        ext = fp.suffix.lower()
        types = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
                 ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
                 ".ttf": "font/ttf", ".woff2": "font/woff2", ".json": "application/json"}
        h = cors(self, {"content-type": types.get(ext, "application/octet-stream"), "content-length": str(size)})
        self.send_response(200)
        for k, v in h.items():
            self.send_header(k, str(v))
        self.end_headers()
        if self.command != "HEAD":
            # for HEAD we didn't read; for GET write
            if not data:
                data = fp.read_bytes()
            self.wfile.write(data)
        ms = int((time.time() - start) * 1000)
        log(f"{self.command} {self._path()} 200 {ms}ms {size}B")


def main(argv=None):
    global REL
    ap = argparse.ArgumentParser(description="CHOOB TUBE WEB local relay")
    ap.add_argument("--lan", action="store_true", help="listen on all interfaces (plain HTTP)")
    ap.add_argument("--port", type=int, default=0)
    ap.add_argument("--dir", default=str(HERE), help="directory with config.json / secrets / site/")
    args = ap.parse_args(argv)
    here = Path(args.dir).resolve()
    global _LOG_FP
    try:
        _LOG_FP = open(here / "relay.log", "a", encoding="utf-8")
    except Exception:
        _LOG_FP = None
    try:
        REL = Relay(here, lan=args.lan)
    except Exception as e:
        # never log the exception text if it might contain a URL; type + generic message only
        log(f"failed to start ({type(e).__name__})")
        raise
    if args.port:
        REL.port = args.port
    if not REL.pin or not REL.m3u():
        log("relay has no page PIN or playlist link in secrets.json / secrets.dpapi — API will return 503/404 until they are set")
    httpd = ThreadingHTTPServer((REL.bind, REL.port), Handler)
    log(f"listening on {REL.bind}:{REL.port}  site={'yes' if (REL.site / 'index.html').is_file() else 'missing'}")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        log("stopped")
        httpd.server_close()

if __name__ == "__main__":
    main()
