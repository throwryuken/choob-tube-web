#!/usr/bin/env python3
"""Page-PIN gate only, against the static site. Uses a fake PIN + hash override. Never uses the real PIN."""
import hashlib, os, sys, time, subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parents[1]
PATH = (ROOT / ".sitepath").read_text().strip()
SITE = f"http://127.0.0.1:18080/{PATH}/"
FAKE = "2468"
salt, it = "11" * 16, 10000
hx = hashlib.pbkdf2_hmac("sha256", FAKE.encode(), bytes.fromhex(salt), it).hex()
INIT = f"window.__GATE_OVERRIDE={{v:1,iter:{it},salt:'{salt}',hash:'{hx}'}};"
SHOTS = ROOT / "shots"
fails = []
def ok(n, c, e=""):
    print(("PASS " if c else "FAIL ") + n, e, flush=True)
    if not c: fails.append(n)

def main():
    srv = subprocess.Popen([sys.executable, "-m", "http.server", "18080", "--bind", "127.0.0.1", "--directory", str(ROOT / "docs")],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.4)
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome")
            ctx = b.new_context(viewport={"width": 1280, "height": 800})
            pg = ctx.new_page(); errs = []
            pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
            pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.add_init_script(INIT)
            pg.goto(SITE)
            pg.wait_for_selector("#fGate")
            pg.screenshot(path=str(SHOTS / "gate-1280x800.png"))
            # also a phone-sized frame of the same gate
            # (we resize later after this first shot)
            # chrome hidden
            hidden = pg.evaluate("!document.querySelector('#top') || document.querySelector('#top').offsetParent===null || document.body.classList.contains('is-locked')")
            ok("gate hides the app chrome", hidden)
            pg.fill("#gatePin", "0000"); pg.click("#fGate [type=submit]"); pg.wait_for_function("document.querySelector('#gErr')?.textContent?.trim().length>0")
            ok("wrong fake PIN is rejected", "wrong" in pg.locator("#gErr").inner_text().lower())
            pg.screenshot(path=str(SHOTS / "gate-error-1280x800.png"))
            pg.fill("#gatePin", FAKE); pg.click("#fGate [type=submit]")
            pg.wait_for_selector("#fBackend", timeout=15000)
            ok("correct fake PIN opens setup", pg.locator("#fBackend").count() == 1)
            pg.reload(); pg.wait_for_selector("#fBackend")
            ok("gate pass is remembered", pg.locator("#fGate").count() == 0)
            # hash function agrees with Python
            agreed = pg.evaluate(f"() => window.__ctw.hashOk({FAKE!r})")
            # hashOk is async
            agreed = pg.evaluate(f"window.__ctw.hashOk({FAKE!r})")
            ok("browser PBKDF2 matches the Python hash", agreed is True)
            bad = pg.evaluate("window.__ctw.hashOk('0000')")
            ok("browser hash rejects a wrong PIN", bad is False)
            real = [e for e in errs if "favicon" not in e and "404" not in e]
            ok("no console errors", not real, "; ".join(real[:3]))
            b.close()
    finally:
        srv.terminate()
    print(f"{'PASS' if not fails else 'FAIL'} gate-smoke {len(fails)} failed")
    sys.exit(1 if fails else 0)
if __name__ == "__main__":
    main()
