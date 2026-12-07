#!/usr/bin/env python3
"""Local tests for the CHOOB TUBE WEB relay against the synthetic origin. Never prints URLs."""
import json, os, sys, time, urllib.request, urllib.error, base64, subprocess, shutil, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIX = ROOT / "test" / "fixtures-out"
ORIGIN = int(os.environ.get("FIX_PORT", "18791"))
PIN = "2468"  # fake test PIN, not the real page PIN
R = {"pass": [], "fail": []}

def ok(name, cond, extra=""):
    (R["pass"] if cond else R["fail"]).append(name)
    print(("PASS " if cond else "FAIL ") + name + ((" " + extra) if extra else ""), flush=True)

def b64u(s):
    return base64.urlsafe_b64encode(s.encode()).decode().rstrip("=")

def req(port, path, method="GET", token=None, body=None, headers=None, origin="https://throwryuken.github.io", timeout=30):
    h = {"Origin": origin} if origin else {}
    if token:
        h["authorization"] = "Bearer " + token
    if body is not None:
        h["content-type"] = "application/json"
        data = json.dumps(body).encode()
    else:
        data = None
    if headers:
        h.update(headers)
    r = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=data, headers=h, method=method)
    try:
        u = urllib.request.urlopen(r, timeout=timeout)
        raw = u.read()
        return u.status, {k.lower(): v for k, v in u.headers.items()}, raw
    except urllib.error.HTTPError as e:
        return e.status, {k.lower(): v for k, v in e.headers.items()}, e.read()

def wait_up(port, n=50):
    for _ in range(n):
        try:
            st, _, _ = req(port, "/v1/health")
            if st == 200:
                return
        except Exception:
            time.sleep(0.1)
    raise SystemExit(f"relay on {port} did not start")

def start_origin():
    return subprocess.Popen([sys.executable, str(ROOT / "tools" / "origin.py"), str(FIX), str(ORIGIN)],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

def start_relay(port):
    td = Path(tempfile.mkdtemp(prefix="ctw-relay-"))
    shutil.copytree(ROOT / "relay" / "site", td / "site")
    (td / "config.json").write_text(json.dumps({"bind": "127.0.0.1", "port": port, "lan": False, "site_dir": "site"}))
    (td / "secrets.json").write_text(json.dumps({
        "page_pin": PIN, "token": "", "relay_key": os.urandom(32).hex(),
        "m3u_url": f"http://127.0.0.1:{ORIGIN}/list.m3u",
        "epg_url": f"http://127.0.0.1:{ORIGIN}/guide.xml",
    }))
    os.chmod(td / "secrets.json", 0o600)
    logf = open(td / "relay.log", "w")
    proc = subprocess.Popen([sys.executable, str(ROOT / "relay" / "choob_tube_relay.py"), "--dir", str(td), "--port", str(port)],
                            stdout=logf, stderr=logf)
    wait_up(port)
    return td, proc, logf

def stop(proc, td, logf=None):
    if logf:
        try: logf.close()
        except Exception: pass
    if proc:
        proc.terminate()
        try: proc.wait(timeout=5)
        except Exception: proc.kill()
    if td:
        shutil.rmtree(td, ignore_errors=True)

def main():
    if not (FIX / "list.m3u").exists():
        subprocess.check_call([sys.executable, str(ROOT / "tools" / "gen-fixtures.py"), str(FIX)], cwd=str(ROOT))
    orig = start_origin()
    time.sleep(0.4)
    # ---- lockout on its own port ----
    td1, p1, l1 = None, None, None
    td2, p2, l2 = None, None, None
    try:
        td1, p1, l1 = start_relay(18766)
        st, h, b = req(18766, "/v1/health")
        ok("health is public", st == 200 and json.loads(b)["service"] == "choob-tube-relay")
        st, _, _ = req(18766, "/v1/proxy/list?which=m3u")
        ok("proxy list needs auth", st == 401)
        st, h, _ = req(18766, "/", method="OPTIONS",
                       headers={"Access-Control-Request-Private-Network": "true", "Access-Control-Request-Method": "GET"})
        ok("CORS + Private-Network-Access on preflight",
           st == 204 and h.get("access-control-allow-private-network") == "true")
        st, _, _ = req(18766, "/v1/gate", method="POST", body={"pin": "0000"})
        ok("wrong PIN is 401", st == 401)
        for _ in range(4):
            req(18766, "/v1/gate", method="POST", body={"pin": "0000"})
        st, _, b = req(18766, "/v1/gate", method="POST", body={"pin": "0000"})
        ok("5 wrong PINs then lockout (429)", st == 429)
        st, _, _ = req(18766, "/v1/gate", method="POST", body={"pin": PIN})
        ok("right PIN is also locked during the lockout", st == 429)
        stop(p1, td1, l1); p1 = td1 = l1 = None

        # ---- happy path on a fresh instance ----
        td2, p2, l2 = start_relay(18767)
        st, _, b = req(18767, "/v1/gate", method="POST", body={"pin": PIN, "device": "test"})
        tok = json.loads(b).get("token", "") if st == 200 else ""
        ok("right PIN returns a session token", st == 200 and len(tok) == 64)
        t0 = time.time()
        st, h, b = req(18767, "/v1/proxy/list?which=m3u", token=tok, timeout=60)
        ok("playlist proxy", st == 200 and len(b) > 1000, f"status={st} bytes={len(b)} ms={int((time.time()-t0)*1000)}")
        t0 = time.time()
        st, h, b = req(18767, "/v1/proxy/list?which=epg", token=tok, timeout=120)
        ok("guide proxy", st == 200 and len(b) > 1000, f"status={st} bytes={len(b)} ms={int((time.time()-t0)*1000)}")
        st, _, raw = req(18767, "/v1/config", token=tok)
        cfg = json.loads(raw) if st == 200 else {}
        ok("config does not leak source links", st == 200 and not cfg.get("m3uUrl") and not cfg.get("epgUrl"))

        mp4 = f"http://127.0.0.1:{ORIGIN}/media/movie.mp4"
        ts = f"http://127.0.0.1:{ORIGIN}/media/live.ts"
        hls = f"http://127.0.0.1:{ORIGIN}/media/hls/index.m3u8"
        t0 = time.time()
        st, h, b = req(18767, f"/v1/proxy/stream?u={b64u(mp4)}&t={tok}", token=tok, headers={"range": "bytes=0-1023"})
        ok("MP4 Range", st in (200, 206) and len(b) == 1024,
           f"status={st} ct={h.get('content-type','')} bytes={len(b)} ms={int((time.time()-t0)*1000)}")
        t0 = time.time()
        st, h, b = req(18767, f"/v1/proxy/stream?u={b64u(ts)}&t={tok}", token=tok)
        ok("MPEG-TS", st == 200 and len(b) > 1000,
           f"status={st} ct={h.get('content-type','')} bytes={len(b)} ms={int((time.time()-t0)*1000)}")
        t0 = time.time()
        st, h, b = req(18767, f"/v1/proxy/stream?u={b64u(hls)}&t={tok}", token=tok)
        segs = [ln for ln in b.decode().splitlines() if ln and not ln.startswith("#")]
        ok("HLS playlist rewritten through the proxy",
           st == 200 and segs and all("/v1/proxy/stream?u=" in s for s in segs),
           f"status={st} segs={len(segs)} ms={int((time.time()-t0)*1000)}")
        if segs:
            q = segs[0].split(f"127.0.0.1:18767", 1)[-1]
            t0 = time.time()
            st, h, b = req(18767, q, token=tok)
            ok("HLS segment through rewritten link", st == 200 and len(b) > 0,
               f"status={st} ct={h.get('content-type','')} bytes={len(b)} ms={int((time.time()-t0)*1000)}")
        st, _, _ = req(18767, f"/v1/proxy/stream?u={b64u('http://evil.example/x.ts')}&t={tok}", token=tok)
        ok("foreign host is 403", st == 403)
        st, _, b = req(18767, "/")
        ok("serves the web app", st == 200 and b"CHOOB TUBE" in b)
        # close log to flush
        l2.close(); l2 = None
        logtxt = (td2 / "relay.log").read_text(errors="replace")
        ok("relay log has no http URLs", "http://" not in logtxt and "https://" not in logtxt, f"log bytes={len(logtxt)}")
    finally:
        stop(p1, td1, l1)
        stop(p2, td2, l2)
        orig.terminate()
        try: orig.wait(timeout=3)
        except Exception: orig.kill()

    print(f"\n{len(R['pass'])} passed, {len(R['fail'])} failed")
    json.dump(R, open(ROOT / "test" / "relay-test-results.json", "w"), indent=1)
    sys.exit(1 if R["fail"] else 0)

if __name__ == "__main__":
    main()
