#!/usr/bin/env python3
"""CHOOB TUBE WEB smoke test (headless Chrome via Playwright) against the local synthetic stack (tools/dev-up.sh).
Never prints stream URLs: only counts, timings and pass/fail."""
import json, os, sys, time
import hashlib
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATH = open(os.path.join(ROOT, ".sitepath")).read().strip()
SITE = f"http://127.0.0.1:8080/{PATH}/"; BACK = "http://127.0.0.1:8787"; PIN = "test-pin-0000"
SHOTS = os.path.join(ROOT, "shots"); os.makedirs(SHOTS, exist_ok=True)
SIZES = [(360, 780), (1280, 800), (1920, 1080), (3840, 2160)]
EXTRA = [(390, 844), (344, 882), (384, 832), (690, 829), (884, 1104), (1440, 900)]
R = {"pass": [], "fail": [], "metrics": {}}
def ok(name, cond, extra=""):
    (R["pass"] if cond else R["fail"]).append(name + (f" ({extra})" if extra else "")); print(("PASS " if cond else "FAIL ") + name, extra, flush=True)
LONGTASK = "window.__lt=[];new PerformanceObserver(l=>{for(const e of l.getEntries())window.__lt.push(e.duration)}).observe({entryTypes:['longtask']});"
# Page-gate tests use a FAKE pin and a matching hash override. The real page PIN is never used here.
GATE_FAKE = "2468"
_GATE_SALT = "11" * 16
_GATE_ITER = 10000
_GATE_HASH = hashlib.pbkdf2_hmac("sha256", GATE_FAKE.encode(), bytes.fromhex(_GATE_SALT), _GATE_ITER).hex()
GATE_OVERRIDE = (
    LONGTASK
    + f";window.__GATE_OVERRIDE={{v:1,iter:{_GATE_ITER},salt:'{_GATE_SALT}',hash:'{_GATE_HASH}'}};"
)
def open_gate(pg, pin=GATE_FAKE, expect_ok=True):
    pg.wait_for_selector("#fGate")
    pg.fill("#gatePin", pin)
    pg.click("#fGate [type=submit]")
    if expect_ok:
        pg.wait_for_selector("#fBackend, #view .ct-h2, #view .row, #view .empty", timeout=15000)
    else:
        pg.wait_for_function("document.querySelector('#gErr')?.textContent?.trim().length>0")
def tab(pg, t):
    pg.click(f"#{'tabsWide' if pg.viewport_size['width'] >= 1024 else 'tabsBottom'} [data-tab={t}]"); pg.wait_for_timeout(250)
def scroll_last(pg, sel_item, label):
    """Scroll the virtual list to the very bottom and check the last item's index is rendered."""
    n = pg.evaluate("document.querySelector('#sc .vinner') ? 1 : 0")
    if not n: return ok(f"{label}: list present", False)
    pg.evaluate("const s=document.querySelector('#sc');s.scrollTop=s.scrollHeight"); pg.wait_for_timeout(300)
    pg.evaluate("const s=document.querySelector('#sc');s.scrollTop=s.scrollHeight"); pg.wait_for_timeout(300)
    return pg.evaluate(f"[...document.querySelectorAll('#sc {sel_item}')].map(e=>e.dataset.k)")
def run():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--autoplay-policy=no-user-gesture-required"])
        for (w, h) in SIZES:
            tag = f"{w}x{h}"; ctx = b.new_context(viewport={"width": w, "height": h}); pg = ctx.new_page()
            errs = []
            pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
            pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.add_init_script(GATE_OVERRIDE)
            pg.goto(SITE); pg.wait_for_selector("#fGate")
            if w in (360, 1280):
                if w == 1280: pg.screenshot(path=f"{SHOTS}/gate-{tag}.png")
                # wrong pin stays on the gate
                open_gate(pg, "0000", expect_ok=False)
                err = pg.locator("#gErr").inner_text()
                ok(f"{tag} wrong page PIN is rejected", "Wrong" in err or "wrong" in err.lower() or "PIN" in err)
                pg.screenshot(path=f"{SHOTS}/gate-error-{tag}.png")
                open_gate(pg, GATE_FAKE, expect_ok=True)
                if w == 1280:
                    ok(f"{tag} fake page PIN opens the setup screen", pg.locator("#fBackend").count() == 1)
                    # memory: reload should skip the gate
                    pg.reload(); pg.wait_for_selector("#fBackend, #view .row", timeout=15000)
                    ok(f"{tag} page PIN is remembered in localStorage", pg.locator("#fGate").count() == 0)
            else:
                open_gate(pg, GATE_FAKE, expect_ok=True)
            pg.wait_for_selector("#fBackend")
            if w == 1280: pg.screenshot(path=f"{SHOTS}/setup-{tag}.png")
            pg.fill("[name=backend]", BACK); pg.fill("[name=pin]", PIN); t0 = time.time(); pg.click("#fBackend [type=submit]")
            pg.wait_for_function("window.__ctw.D && window.__ctw.D.live.length>0", timeout=120000); t1 = time.time()
            pg.wait_for_function("window.__ctw.D && window.__ctw.D.gts>0", timeout=180000); t2 = time.time()
            d = pg.evaluate("({live:__ctw.D.live.length,movies:__ctw.D.movies.length,shows:__ctw.D.shows.length,entries:__ctw.D.entries,guideCh:Object.keys(__ctw.D.byId).length,lt:Math.max(0,...window.__lt),ltn:window.__lt.filter(x=>x>200).length})")
            R["metrics"][tag] = {**d, "playlist_s": round(t1 - t0, 1), "guide_s": round(t2 - t1, 1)}
            ok(f"{tag} playlist+guide load", d["live"] > 6000 and d["guideCh"] > 6000, json.dumps(R["metrics"][tag]))
            ok(f"{tag} no main-thread freeze (longest task < 1000 ms)", d["lt"] < 1000, f"longest {round(d['lt'])} ms, {d['ltn']} over 200 ms")
            # every tab renders, top bar controls on every tab root
            for t, sel in [("home", ".row"), ("guide", ".grow"), ("ondemand", ".tile"), ("sports", ".row"), ("favorites", ".empty,.row"), ("search", ".sbox")]:
                tab(pg, t); pg.wait_for_selector(f"#view {sel.split(',')[0]}, #view {sel.split(',')[-1]}", timeout=10000)
                top = pg.evaluate("['#srcPill','#btnRefresh','#btnGear'].every(s=>{const e=document.querySelector(s);const r=e.getBoundingClientRect();return r.width>0&&r.height>0})")
                ok(f"{tag} tab {t} renders with pill/refresh/gear", pg.locator(f"#view {sel.split(',')[0]}").count() + pg.locator(f"#view {sel.split(',')[-1]}").count() > 0 and top)
                if t in ("home", "guide", "ondemand", "sports") or w == 1280: pg.screenshot(path=f"{SHOTS}/{t}-{tag}.png")
            # long lists reach the very last item (no page-size cap)
            if w in (360, 1920):
                tab(pg, "ondemand"); keys = scroll_last(pg, ".tile", "movies"); last = pg.evaluate("__ctw.D.movies.at(-1).k")
                ok(f"{tag} Movies scroll reaches last of {d['movies']}", last in keys)
                pg.click("[data-vod=shows]"); pg.wait_for_timeout(200); keys = scroll_last(pg, ".tile", "shows"); last = pg.evaluate("__ctw.D.shows.at(-1).k")
                ok(f"{tag} Shows scroll reaches last of {d['shows']}", last in keys)
                if w == 360: pg.screenshot(path=f"{SHOTS}/shows-end-{tag}.png")
                pg.click("[data-vod=movies]")
                tab(pg, "home"); keys = scroll_last(pg, ".row", "home"); last = pg.evaluate("__ctw.D.live.at(-1).k")
                ok(f"{tag} Home channel list reaches last of {d['live']}", last in keys)
                tab(pg, "guide"); keys = scroll_last(pg, ".gch", "guide"); last = pg.evaluate("__ctw.D.live.filter(c=>__ctw.D.byId[c.id?c.id.toLowerCase():'n:'+c.k.slice(2)]).at(-1).k")
                ok(f"{tag} Guide reaches last channel", last in keys)
                tab(pg, "search"); pg.fill("#q", "test movie"); pg.wait_for_timeout(600); keys = scroll_last(pg, ".row", "search")
                ok(f"{tag} Search results reach the end (2000 cap shown)", len(keys) > 0 and pg.evaluate("document.querySelector('#sc .vinner').style.height") == f"{2000*72}px")
            if w == 1280:
                # favorites isolation across sources (backend KV may already hold a leftover default favorite)
                tab(pg, "home"); before = pg.evaluate("__ctw.favs('default')"); pg.locator("#sc .star:not(.is-on)").first.click(); pg.wait_for_timeout(200); fk = pg.evaluate("__ctw.favs('default')")
                ok("favorite saved on default", len(fk) == len(before) + 1, f"{len(before)} -> {len(fk)}")
                pg.click("#btnGear"); pg.click("#addSrc2"); pg.fill("#fAdd [name=name]", "xxx"); pg.fill("#fAdd [name=m3u]", "http://127.0.0.1:18791/xxx.m3u"); pg.click("#fAdd [type=submit]")
                pg.wait_for_function("__ctw.D && __ctw.D.live.length===200", timeout=30000)
                tab(pg, "favorites"); ok("xxx starts with no favorites (default's don't leak in)", pg.locator("#view .empty").count() == 1)
                tab(pg, "home"); pg.click("#sc .row .star >> nth=0"); pg.click("#sc .row .star >> nth=1")
                xk = pg.evaluate("__ctw.favs(__ctw.cfg.active)"); ok("xxx favorites saved", len(xk) == 2)
                pg.screenshot(path=f"{SHOTS}/xxx-source-{tag}.png")
                pg.click("#srcPill"); pg.click("[data-pick=default]"); pg.wait_for_function("__ctw.cfg.active==='default' && __ctw.D && __ctw.D.live.length>6000", timeout=60000)
                tab(pg, "favorites"); names = pg.locator("#view .rtitle").all_inner_texts()
                ok("default favorites show no xxx items", len(names) == len(fk) and not any("XXX" in n for n in names), f"{len(names)} shown, expected {len(fk)}")
                st = pg.evaluate(f"fetch('{BACK}/v1/state',{{headers:{{authorization:'Bearer '+__ctw.cfg.token}}}}).then(r=>r.json())")
                ok("backend favorites hold only default's list", st["favorites"] == fk and not any(k in st["favorites"] for k in xk))
                pg.screenshot(path=f"{SHOTS}/favorites-{tag}.png")
            # playback through the proxy + keyboard controls: a movie (MP4), a live MPEG-TS channel, an HLS channel
            if w in (1280, 360):
                tab(pg, "search"); pg.fill("#q", "Test Movie 00002"); pg.wait_for_timeout(500); pg.click("#sc .row >> nth=0")
                pg.wait_for_function("document.querySelector('#video').currentTime>1", timeout=30000)
                ok(f"{tag} movie plays through proxy", True)
                v = lambda e: pg.evaluate(f"(()=>{{const v=document.querySelector('#video');return {e}}})()")
                pg.keyboard.press("l"); pg.wait_for_timeout(500); a = v("v.currentTime"); ok(f"{tag} L = +30 s", a > 25, f"t={a:.1f}")
                pg.keyboard.press("j"); pg.wait_for_timeout(500); a2 = v("v.currentTime"); ok(f"{tag} J = -30 s", a2 < a - 20, f"t={a2:.1f}")
                pg.keyboard.press("ArrowRight"); pg.wait_for_timeout(400); a3 = v("v.currentTime"); ok(f"{tag} Right = +10 s", a3 > a2 + 8)
                m0 = v("v.muted"); pg.keyboard.press("m"); ok(f"{tag} M toggles mute", v("v.muted") != m0); pg.keyboard.press("m")
                pg.keyboard.press("ArrowDown"); ok(f"{tag} Down lowers volume", v("v.volume") < 1)
                pg.mouse.move(w / 2, h / 2); pg.mouse.wheel(0, -200); pg.wait_for_timeout(100); ok(f"{tag} wheel raises volume", v("v.volume") >= 0.99)
                pg.keyboard.press(" "); pg.wait_for_timeout(200); ok(f"{tag} Space pauses", v("v.paused")); pg.keyboard.press(" "); pg.wait_for_timeout(300); ok(f"{tag} Space plays", not v("v.paused"))
                box = pg.locator("#pBar").bounding_box(); pg.mouse.move(w / 2, h / 2); pg.wait_for_timeout(100)
                pg.mouse.click(box["x"] + box["width"] * 0.25, box["y"] + box["height"] / 2); pg.wait_for_timeout(400); a4 = v("v.currentTime"); ok(f"{tag} click bar seeks to 25%", 7 < a4 < 14, f"t={a4:.1f}")
                pg.mouse.move(box["x"] + 5, box["y"] + 14); pg.mouse.down(); pg.mouse.move(box["x"] + box["width"] * 0.75, box["y"] + 14, steps=8); pg.mouse.up(); pg.wait_for_timeout(400)
                a5 = v("v.currentTime"); ok(f"{tag} drag bar seeks to 75%", 26 < a5 < 34, f"t={a5:.1f}")
                if w == 1280:
                    pg.locator("#pBar").focus(); pg.wait_for_timeout(200)
                    ok(f"{tag} seek bar has keyboard focus", pg.evaluate("document.activeElement && document.activeElement.id==='pBar'"))
                    pg.screenshot(path=f"{SHOTS}/seek-knob-focus-{tag}.png")
                pg.keyboard.press("f"); pg.wait_for_timeout(500); ok(f"{tag} F enters fullscreen", pg.evaluate("!!document.fullscreenElement"))
                pg.screenshot(path=f"{SHOTS}/player-vod-{tag}.png"); pg.keyboard.press("f"); pg.wait_for_timeout(400)
                pg.keyboard.press("Escape"); pg.wait_for_timeout(300); ok(f"{tag} Esc closes player", pg.evaluate("document.querySelector('#player').hidden"))
                for q, label in [("NEWS Channel 0001", "live MPEG-TS (mpegts.js)"), ("ESPN+ 00", "live HLS (hls.js)")]:
                    tab(pg, "search"); pg.fill("#q", q); pg.wait_for_timeout(500); pg.click("#sc .row >> nth=0")
                    try: pg.wait_for_function("document.querySelector('#video').currentTime>1.5", timeout=30000); good = True
                    except Exception: good = False
                    ok(f"{tag} {label} plays through proxy", good)
                    if w == 1280: pg.screenshot(path=f"{SHOTS}/player-live-{'ts' if 'TS' in label else 'hls'}-{tag}.png")
                    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
            # Art Director extra widths: same loaded session, just resize (avoids a 6× playlist re-parse)
            if w == 1280:
                for ew, eh in EXTRA:
                    etag = f"{ew}x{eh}"
                    pg.set_viewport_size({"width": ew, "height": eh})
                    pg.evaluate("window.__ctw.render()")
                    pg.wait_for_timeout(400)
                    R["metrics"][etag] = {"from": "1280-resize"}
                    for tn, sel in [("home", ".row"), ("guide", ".grow"), ("ondemand", ".tile"), ("sports", ".row,.ctw-event"), ("favorites", ".empty,.row"), ("search", ".sbox")]:
                        tab(pg, tn); pg.wait_for_selector(f"#view {sel.split(',')[0]}, #view {sel.split(',')[-1]}", timeout=10000)
                        top = pg.evaluate("['#srcPill','#btnRefresh','#btnGear'].every(s=>{const e=document.querySelector(s);const r=e.getBoundingClientRect();return r.width>0&&r.height>0})")
                        ok(f"{etag} tab {tn} renders with pill/refresh/gear", pg.locator(f"#view {sel.split(',')[0]}").count() + pg.locator(f"#view {sel.split(',')[-1]}").count() > 0 and top)
                        if tn in ("home", "guide", "ondemand", "sports"):
                            pg.screenshot(path=f"{SHOTS}/{tn}-{etag}.png")
                    if ew in (390, 1440):
                        tab(pg, "search"); pg.fill("#q", "Test Movie 00002"); pg.wait_for_timeout(500); pg.click("#sc .row >> nth=0")
                        try:
                            pg.wait_for_function("document.querySelector('#video').currentTime>0.2", timeout=20000)
                            pg.mouse.move(ew / 2, eh / 2); pg.wait_for_timeout(200)
                            pg.screenshot(path=f"{SHOTS}/player-vod-{etag}.png")
                            ok(f"{etag} movie player opens", True)
                        except Exception as e:
                            ok(f"{etag} movie player opens", False, str(e)[:80])
                        pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
                pg.set_viewport_size({"width": w, "height": h})
            # reload: opens from IndexedDB cache, no refetch
            t3 = time.time(); pg.reload(); pg.wait_for_function("window.__ctw.D && window.__ctw.D.live.length>0 && window.__ctw.D.gts>0", timeout=60000)
            R["metrics"][tag]["cached_open_s"] = round(time.time() - t3, 1)
            real = [e for e in errs if "favicon" not in e]
            ok(f"{tag} no console errors", not real, "; ".join(x[:120] for x in real[:5]))
            ctx.close()
        b.close()
    json.dump(R, open(os.path.join(ROOT, "test/smoke-results.json"), "w"), indent=1)
    print(f"\n{len(R['pass'])} passed, {len(R['fail'])} failed"); sys.exit(1 if R["fail"] else 0)
run()
