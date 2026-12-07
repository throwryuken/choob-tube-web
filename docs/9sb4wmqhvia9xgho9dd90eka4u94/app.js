// CHOOB TUBE WEB v0.1.0 — secret-free shell. Backend URL, token and own-source links live only in this browser's localStorage.
// VD no-poll rule: no setInterval anywhere; data refreshes only on open (when stale) or the refresh button.
"use strict";
const VERSION = "0.2.2";
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const I = {
  home: "home",
  guide: "view_timeline",
  vod: "video_library",
  sports: "sports",
  fav: "star",
  search: "search",
  refresh: "refresh",
  gear: "settings",
  close: "close",
  play: "play_arrow",
  pause: "pause",
  back: "replay_30",
  fwd: "forward_30",
  vol: "volume_up",
  mute: "volume_off",
  full: "fullscreen",
  exitfull: "fullscreen_exit",
  error: "error",
  lock: "lock",
  movie: "movie",
  sort: "sort",
  check: "check",
};
const svg = (n) => `<span class="ms" aria-hidden="true">${I[n]}</span>`;
const TABS = [["home", "Home", "home"], ["guide", "Guide", "guide"], ["ondemand", "On Demand", "vod"], ["sports", "Sports", "sports"], ["favorites", "Favorites", "fav"], ["search", "Search", "search"]];

// ---------- settings (localStorage only) ----------
const LS = {
  get: (k, d) => { try { const v = localStorage.getItem("ctw." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => localStorage.setItem("ctw." + k, JSON.stringify(v)),
  del: (k) => localStorage.removeItem("ctw." + k),
};
let cfg = LS.get("cfg", null); // {backend, token, device, sources:[{id,name,kind,m3u,epg}], active}
const saveCfg = () => LS.set("cfg", cfg);
let gated = false;

// ---------- page-access PIN gate (hash is in gate-hash.js; the PIN is not in the repo) ----------
const gateSpec = () => window.__GATE_OVERRIDE || window.CTW_GATE || null;
const b64toU8 = (hex) => new Uint8Array(hex.match(/.{2}/g).map((b) => parseInt(b, 16)));
const u8toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function pbkdf2Hex(pin, saltHex, iter) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: b64toU8(saltHex), iterations: iter }, key, 256);
  return u8toHex(bits);
}
const hexEqual = (a, b) => {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};
async function hashOk(pin) {
  const g = gateSpec(); if (!g) return false;
  try { return hexEqual(await pbkdf2Hex(pin, g.salt, g.iter), g.hash); } catch { return false; }
}
const isLoopback = () => ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);
function rememberGate(token) {
  const g = gateSpec();
  if (g) LS.set("gate", g.hash);
  if (token) LS.set("gateTok", token);
  gated = true;
  document.body.classList.remove("is-locked");
}
function storedGateOk() {
  const g = gateSpec();
  return !!(g && LS.get("gate", "") === g.hash);
}
async function callGate(pin, backend) {
  const r = await fetch(backend.replace(/\/+$/, "") + "/v1/gate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pin }) });
  let j = {}; try { j = await r.json(); } catch {}
  if (r.status === 429) throw new Error(j.error || "Too many tries. Wait 15 minutes and try again.");
  if (!r.ok) { const e = new Error(j.error || "Wrong PIN"); e.status = r.status; throw e; }
  return j.token;
}
function applyRelaySession(token, backend) {
  const old = cfg || { sources: [] };
  const sources = old.sources.some((s) => s.id === "default") ? old.sources : [{ id: "default", name: "Default", kind: "backend" }, ...old.sources.filter((s) => s.id !== "default")];
  cfg = { ...old, backend, token, device: old.device || { name: "Web browser" }, sources, active: old.active || "default" };
  saveCfg();
}
async function submitGate(pin) {
  let backend = (cfg && cfg.backend) ? cfg.backend.replace(/\/+$/, "") : "";
  // The relay serves the app at "/", port 8766. The Pages / preview build lives under a long path, so don't call /v1/gate there.
  if (!backend && isLoopback() && (location.port === "8766" || location.pathname === "/" || location.pathname === "/index.html")) backend = location.origin;
  if (backend) {
    try {
      const token = await callGate(pin, backend);
      applyRelaySession(token, backend);
      rememberGate(token);
      return "relay";
    } catch (e) {
      // Wrong PIN / lockout from a real relay or configured backend must not fall through to the public hash.
      if (e.status === 401 || e.status === 429) throw e;
      if (cfg && cfg.backend && e.status && e.status < 500 && e.status !== 404 && e.status !== 503) throw e;
      /* no /v1/gate (Pages, or a static preview): fall through to the hash */
    }
  }
  if (await hashOk(pin)) { rememberGate(); return "hash"; }
  throw new Error("Wrong PIN");
}
function paintPin(val, mode) {
  const box = $("#pinCells"); if (!box) return;
  box.className = "ctw-pin" + (mode === "error" ? " is-error" : "") + (mode === "locked" ? " is-locked" : "");
  const n = (val || "").length;
  [...box.children].forEach((c, i) => {
    c.className = "ctw-pin-cell" + (i >= 4 ? " is-optional" : "") + (i < n ? " is-filled" : "") + (mode !== "locked" && i === n ? " is-active" : "");
  });
}
function renderGate() {
  document.body.classList.add("is-locked");
  const v = $("#view");
  const cells = Array.from({ length: 6 }, (_, i) => `<div class="ctw-pin-cell${i >= 4 ? " is-optional" : ""}${i === 0 ? " is-active" : ""}"></div>`).join("");
  v.innerHTML = `<div class="ctw-auth gate"><div class="ctw-auth-card">
    <img class="ctw-auth-logo" src="assets/ct_logo_lockup@4x.png" width="216" height="60" alt="CHOOB TUBE">
    <h1>Enter the page PIN</h1>
    <p class="note">This keeps casual visitors out of the page. It is not a substitute for the backend or relay lock.</p>
    <form id="fGate">
      <input id="gatePin" class="sr-only" name="pin" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required autofocus pattern="[0-9]*" aria-label="Page PIN">
      <div class="ctw-pin" id="pinCells" aria-hidden="true">${cells}</div>
      <div class="ctw-pin-msg" id="gErr" role="status" aria-live="polite"></div>
      <div class="ct-actions"><button class="ct-btn ct-btn--primary" id="gateGo" type="submit" disabled>Open</button></div>
    </form></div></div>`;
  const pin = $("#gatePin"), go = $("#gateGo"), msg = $("#gErr");
  const sync = () => { const v = pin.value.replace(/\D/g, "").slice(0, 6); if (v !== pin.value) pin.value = v; paintPin(v, ""); go.disabled = v.length < 4; };
  pin.addEventListener("input", sync);
  $("#pinCells").onclick = () => pin.focus();
  $("#fGate").onsubmit = async (e) => {
    e.preventDefault();
    const val = pin.value;
    if (val.length < 4 || go.disabled) return;
    msg.className = "ctw-pin-msg"; msg.textContent = "";
    pin.readOnly = true; go.disabled = true;
    go.innerHTML = `<span class="ctw-spin" aria-hidden="true"></span> Checking…`;
    try {
      await submitGate(val);
      afterGate();
    } catch (er) {
      const locked = /15 minute|too many|locked/i.test(er.message || "") || er.status === 429;
      paintPin(val, locked ? "locked" : "error");
      msg.className = "ctw-pin-msg " + (locked ? "is-locked" : "is-error");
      msg.innerHTML = (locked ? svg("lock") : svg("error")) + " " + esc(er.message || "Wrong PIN");
      go.innerHTML = "Open";
      if (locked) { pin.readOnly = true; go.disabled = true; }
      else { pin.readOnly = false; go.disabled = val.length < 4; pin.focus(); }
    }
  };
  pin.focus();
}
function afterGate() {
  document.body.classList.remove("is-locked");
  render();
  if (cfg) loadSource();
}

const src = () => cfg && (cfg.sources.find((s) => s.id === cfg.active) || cfg.sources[0]);
const favs = (sid = src().id) => LS.get("fav." + sid, []);
const setFavs = (list, sid = src().id) => LS.set("fav." + sid, list);

// ---------- IndexedDB cache ----------
const idb = (() => {
  let dbp;
  const open = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open("ctw", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction("kv", mode); const q = fn(t.objectStore("kv")); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
  return { get: (k) => tx("readonly", (s) => s.get(k)), put: (k, v) => tx("readwrite", (s) => s.put(v, k)), del: (k) => tx("readwrite", (s) => s.delete(k)), clear: () => tx("readwrite", (s) => s.clear()) };
})();

// ---------- worker ----------
const worker = new Worker("parse-worker.js");
let wseq = 0; const wpend = new Map();
worker.onmessage = (e) => {
  const m = e.data;
  if (m.type === "search") { applySearch(m); return; }
  if (m.type === "progress") { const p = wpend.get("progress"); p && p(m); return; }
  const p = wpend.get(m.id); if (!p) return; wpend.delete(m.id);
  m.type === "done" ? p.res(m.result) : p.rej(new Error(m.message));
};
const work = (msg, onProgress) => new Promise((res, rej) => { const id = ++wseq; wpend.set(id, { res, rej }); if (onProgress) wpend.set("progress", onProgress); worker.postMessage({ ...msg, id }); });

// ---------- backend ----------
const api = async (path, opt = {}) => {
  const r = await fetch(cfg.backend.replace(/\/+$/, "") + path, { ...opt, headers: { "content-type": "application/json", ...(cfg.token ? { authorization: "Bearer " + cfg.token } : {}), ...(opt.headers || {}) } });
  let j = null; try { j = await r.json(); } catch {}
  if (!r.ok) { const e = new Error((j && j.error) || "HTTP " + r.status); e.status = r.status; throw e; }
  return j;
};
const b64u = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function streamUrl(u) {
  const s = src();
  if (s.kind === "backend") return `${cfg.backend.replace(/\/+$/, "")}/v1/proxy/stream?u=${b64u(u)}&t=${cfg.token}`;
  return u;
}

// ---------- data ----------
let D = null; // {live, movies, shows, ts, byId, gts, refreshHours}
let loading = false;
const status = (msg, err) => { const el = $("#status"); if (!msg) { el.hidden = true; return; } el.hidden = false; el.textContent = msg; el.classList.toggle("is-err", !!err); };
const fmtN = (n) => n.toLocaleString("en-US");
async function listSource(s) {
  if (s.kind === "backend") {
    const base = cfg.backend.replace(/\/+$/, "");
    return { m3u: base + "/v1/proxy/list?which=m3u", epg: base + "/v1/proxy/list?which=epg", headers: { authorization: "Bearer " + cfg.token } };
  }
  return { m3u: s.m3u, epg: s.epg || "", headers: {} };
}
async function loadSource(force) {
  const s = src(); if (!s) return;
  const sid = s.id;
  D = null; render();
  const cat = await idb.get("cat:" + sid).catch(() => null);
  const epg = await idb.get("epg:" + sid).catch(() => null);
  if (cat && (!cat.ord || cat.ord.v !== 1)) { try { cat.ord = await work({ cmd: "index", movies: cat.movies, shows: cat.shows }); idb.put("cat:" + sid, cat).catch(() => {}); } catch { /* sorts fall back to playlist order */ } }
  if (cat) { D = { ...cat, byId: (epg && epg.byId) || {}, gts: (epg && epg.ts) || 0 }; bindSearchCat(); }
  render();
  let hours = 24;
  if (s.kind === "backend") {
    try { const c = await api("/v1/config"); hours = c.refreshHours || 24; syncFavsDown(); }
    catch (e) { if (e.status === 401) { status("Signed out of the backend. Open settings to sign in again.", true); return; } }
  }
  const stale = (t) => !t || Date.now() - t > hours * 3600e3;
  if (force || !cat || stale(cat.ts)) await refreshCatalog(sid);
  if (cfg.active !== sid) return;
  if (force || !D || !D.gts || stale(D.gts)) await refreshGuide(sid);
}
async function refreshCatalog(sid) {
  if (loading) return; loading = true;
  try {
    const s = cfg.sources.find((x) => x.id === sid); const L = await listSource(s);
    if (!L.m3u) throw new Error("no playlist link for this source");
    status("Loading playlist…");
    const r = await work({ cmd: "m3u", url: L.m3u, headers: L.headers }, (p) => status(`Loading playlist… ${fmtN(p.n)} entries` + (p.total ? ` · ${Math.round(100 * p.got / p.total)}%` : "")));
    const rec = { live: r.live, movies: r.movies, shows: r.shows, entries: r.entries, ord: r.ord, ts: Date.now() };
    await idb.put("cat:" + sid, rec);
    if (cfg.active === sid) { D = { ...rec, byId: (D && D.byId) || {}, gts: (D && D.gts) || 0 }; bindSearchCat(); status(`Playlist: ${fmtN(r.live.length)} channels · ${fmtN(r.movies.length)} movies · ${fmtN(r.shows.length)} shows`); render(); }
  } catch (e) { status("Playlist failed: " + e.message, true); }
  finally { loading = false; }
}
async function refreshGuide(sid) {
  const s = cfg.sources.find((x) => x.id === sid); const L = await listSource(s);
  if (!L.epg || !D) return;
  try {
    status("Loading guide…");
    const wanted = new Set(), names = {};
    for (const c of D.live) { const gid = gidOf(c); wanted.add(gid); names[c.k.slice(2)] = gid; }
    const r = await work({ cmd: "epg", url: L.epg, headers: L.headers, wanted: [...wanted], names }, (p) => status(`Loading guide… ${fmtN(p.n)} programmes` + (p.total ? ` · ${Math.round(100 * p.got / p.total)}%` : "")));
    const rec = { byId: r.byId, ts: Date.now(), programmes: r.programmes, channels: r.channels };
    await idb.put("epg:" + sid, rec);
    if (cfg.active === sid && D) { D.byId = r.byId; D.gts = rec.ts; status(`Guide: ${fmtN(r.channels)} channels with listings (${fmtN(r.programmes)} programmes read)`); render(); }
  } catch (e) { status("Guide failed: " + e.message, true); }
}
const gidOf = (c) => (c.id ? c.id.toLowerCase() : "n:" + c.k.slice(2));
const progsOf = (c) => (D && D.byId[gidOf(c)]) || null;
const nowProg = (c, now = Date.now()) => { const p = progsOf(c); if (!p) return null; for (const x of p) if (x[0] <= now && now < x[1]) return x; return null; };
const nextProg = (c, now = Date.now()) => { const p = progsOf(c); if (!p) return null; for (const x of p) if (x[0] > now) return x; return null; };
const hhmm = (t) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

// favorites: default (backend) source mirrors the backend list; every other source is local-only. Never shared across sources.
async function syncFavsDown() {
  const s = src(); if (s.kind !== "backend" || s.id !== "default") return;
  try { const st = await api("/v1/state"); cfg.rev = st.rev; saveCfg();
    if (!LS.get("favSeeded.default", false)) { setFavs(st.favorites || [], "default"); LS.set("favSeeded.default", true); render(); } } catch {}
}
async function syncFavsUp() {
  const s = src(); if (s.kind !== "backend" || s.id !== "default") return;
  try { const st = await api("/v1/state", { method: "PUT", body: JSON.stringify({ favorites: favs("default"), baseRev: cfg.rev || 0 }) }); cfg.rev = st.rev; saveCfg(); } catch {}
}
function toggleFav(k) {
  const l = favs(); const i = l.indexOf(k);
  i >= 0 ? l.splice(i, 1) : l.unshift(k); setFavs(l); LS.set("favSeeded." + src().id, true); syncFavsUp();
  document.querySelectorAll(`[data-star="${CSS.escape(k)}"]`).forEach((b) => b.classList.toggle("is-on", i < 0));
  if (tab === "favorites") render();
  if (P.item && P.item.k === k) $("#pFav").classList.toggle("is-on", i < 0);
}
const findItem = (k) => {
  if (!D) return null;
  if (k.startsWith("l:")) return D.live.find((c) => c.k === k);
  if (k.startsWith("m:")) return D.movies.find((m) => m.k === k);
  if (k.startsWith("s:")) { const parts = k.split(":"); const sh = D.shows.find((x) => x.k === "s:" + parts[1]); if (!sh) return null; return parts.length > 2 ? { ...sh.eps.find((e) => e.k === k), show: sh } : sh; }
  return null;
};

// ---------- virtual list ----------
function vlist(scroller, { count, rowH, render: rr, grid, mount, label }) {
  const inner = document.createElement("div"); inner.className = "vinner"; (mount || scroller).appendChild(inner);
  let cols = 1, tw = 0, th = rowH, raf = 0, last = "";
  const origin = () => inner.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
  const layout = () => {
    if (grid) { const w = scroller.clientWidth - 2 * grid.pad; cols = Math.max(1, Math.floor((w + grid.gap) / (grid.minW + grid.gap))); tw = (w - (cols - 1) * grid.gap) / cols; th = tw * grid.ratio + grid.extra; }
    inner.style.height = Math.ceil(count / cols) * (grid ? th + grid.gap : rowH) + "px";
  };
  const draw = () => {
    raf = 0; const h = grid ? th + grid.gap : rowH; const top0 = origin();
    const a = Math.max(0, Math.floor((scroller.scrollTop - top0) / h) - 4), b = Math.min(Math.ceil(count / cols), Math.ceil((scroller.scrollTop + scroller.clientHeight - top0) / h) + 4);
    const key = a + ":" + b + ":" + cols; if (key === last) return; last = key;
    let html = "";
    for (let r = a; r < b; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c; if (i >= count) break;
      html += grid ? rr(i, `left:${grid.pad + c * (tw + grid.gap)}px;top:${r * h}px;width:${tw}px;height:${th}px`) : rr(i, `top:${r * h}px;height:${rowH}px`);
    }
    inner.innerHTML = html;
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(draw); };
  scroller.addEventListener("scroll", kick, { passive: true });
  const fs = fastScroll(scroller);
  (scroller._segs || (scroller._segs = [])).push({ top: origin, h: () => (grid ? th + grid.gap : rowH), cols: () => cols, count, label });
  const ro = new ResizeObserver(() => { layout(); last = ""; kick(); fs.update(); }); ro.observe(scroller);
  layout(); draw(); fs.update();
  return { redraw: () => { last = ""; draw(); } };
}

// ---------- fast scroll: a draggable thumb on every virtual list (mouse + touch), with a bubble. Wheel/touch/keys stay precise. No timers. ----------
function fastScroll(sc) {
  if (sc._fs) return sc._fs;
  const host = sc.parentElement;
  const tr = document.createElement("div"); tr.className = "fs"; tr.hidden = true;
  tr.innerHTML = `<div class="fs-thumb" aria-hidden="true"></div><div class="fs-bubble" aria-hidden="true"></div>`;
  host.appendChild(tr);
  if (!sc.classList.contains("guide")) sc.classList.add("fs-on"); // the guide keeps its native bars (it also scrolls sideways)
  const thumb = tr.firstChild, bub = tr.lastChild; let drag = null, raf = 0;
  const geo = () => { const ch = sc.clientHeight, sh = sc.scrollHeight; return { ch, sh, th: Math.max(48, Math.min(ch, Math.round(ch * ch / sh))) }; };
  const labelAt = () => {
    const y = sc.scrollTop, { ch, sh } = geo(); let seg = null;
    for (const s of sc._segs || []) if (y + 1 >= s.top() || !seg) seg = s;
    if (!seg) return "";
    const atEnd = y >= sh - ch - 1; const row = Math.floor(Math.max(0, y - seg.top()) / seg.h());
    const i = atEnd ? seg.count - 1 : Math.min(seg.count - 1, row * seg.cols());
    return seg.label ? seg.label(Math.max(0, i), seg.count) : `${fmtN(Math.max(0, i) + 1)} / ${fmtN(seg.count)}`;
  };
  const paint = () => {
    raf = 0; const { ch, sh, th } = geo(); const can = sh > ch + 1; tr.hidden = !can; if (!can) return;
    tr.style.top = sc.offsetTop + "px"; tr.style.height = ch + "px"; tr.style.right = Math.max(0, sc.offsetWidth - sc.clientWidth) + "px";
    const y = (sc.scrollTop / (sh - ch)) * (ch - th); thumb.style.height = th + "px"; thumb.style.transform = `translateY(${y}px)`;
    bub.style.transform = `translateY(${y + th / 2 - 20}px)`;
    if (drag) bub.textContent = labelAt();
  };
  const update = () => { if (!raf) raf = requestAnimationFrame(paint); };
  sc.addEventListener("scroll", update, { passive: true });
  thumb.addEventListener("pointerdown", (e) => { if (e.button) return; e.preventDefault(); thumb.setPointerCapture(e.pointerId); drag = { y: e.clientY, top: sc.scrollTop }; tr.classList.add("is-drag"); paint(); });
  thumb.addEventListener("pointermove", (e) => {
    if (!drag) return; const { ch, sh, th } = geo(); const span = ch - th; if (span <= 0) return;
    sc.scrollTop = Math.max(0, Math.min(sh - ch, drag.top + ((e.clientY - drag.y) / span) * (sh - ch)));
    if (!raf) raf = requestAnimationFrame(paint);
  });
  const end = () => { drag = null; tr.classList.remove("is-drag"); };
  thumb.addEventListener("pointerup", end); thumb.addEventListener("pointercancel", end); thumb.addEventListener("lostpointercapture", end);
  return (sc._fs = { update, labelAt });
}
// PageUp / PageDown / Home / End scroll the current list (not while typing, in the player, or in a sheet)
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented) return;
  const k = e.key; if (k !== "PageUp" && k !== "PageDown" && k !== "Home" && k !== "End") return;
  if (!$("#player").hidden || !$("#sheet").hidden || $("#fGate")) return;
  const tg = e.target; if (tg && (/^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName) || tg.isContentEditable || tg.id === "pBar")) return;
  const sc = $("#view #sc"); if (!sc || sc.scrollHeight <= sc.clientHeight) return;
  e.preventDefault();
  if (k === "Home") sc.scrollTop = 0; else if (k === "End") sc.scrollTop = sc.scrollHeight;
  else sc.scrollTop += (k === "PageDown" ? 1 : -1) * Math.round(sc.clientHeight * 0.9);
});
const monogram = (n) => esc(((n || "TV").replace(/[^A-Za-z0-9 ]/g, "").split(" ").filter(Boolean)[0] || "TV").slice(0, 6).toUpperCase());
const tileImg = (o) => o.l ? `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(o.l)}" alt="" onerror="this.remove()">` : monogram(o.n);
const star = (k) => `<button class="star${favs().includes(k) ? " is-on" : ""}" data-star="${esc(k)}" aria-label="Favorite" title="Favorite">${svg("fav")}</button>`;
function chRow(c, style) {
  const np = nowProg(c); const now = Date.now();
  const sub = np ? `${esc(np[2])} · until ${hhmm(np[1])}` : esc(c.g || "");
  const bar = np ? `<div class="nowbar"><i style="width:${Math.round(100 * (now - np[0]) / (np[1] - np[0]))}%"></i></div>` : "";
  return `<div class="row" style="${style}" data-k="${esc(c.k)}" tabindex="0" role="button"><span class="rno">${c.no}</span><span class="mono-tile">${tileImg(c)}</span><div class="rtext"><div class="rtitle">${esc(c.n)}</div><div class="rsub">${sub}</div>${bar}</div>${star(c.k)}</div>`;
}
function vodTile(o, style) {
  const meta = o.eps ? `${o.eps.length} episode${o.eps.length === 1 ? "" : "s"}` : (o.y || "Movie");
  const art = o.l ? tileImg(o) : `<span class="ctw-ph-ic" aria-hidden="true">${svg("movie")}</span><span class="ctw-ph-t">${esc(o.n)}</span>`;
  return `<div class="tile" style="${style}" data-k="${esc(o.k)}" tabindex="0" role="button"><div class="tart">${art}</div><div class="tname">${esc(o.n)}</div><div class="tmeta">${esc(meta)}</div></div>`;
}

// ---------- views ----------
let tab = LS.get("tab", "home"); let homeCat = "all"; let vodKind = "movies"; let query = "";
function setTab(t) { tab = t; LS.set("tab", t); render(); $("#view").focus({ preventScroll: true }); }
function drawTabs() {
  const h = TABS.map(([id, label, ic]) => `<button class="tab${tab === id ? " is-on" : ""}" data-tab="${id}" aria-current="${tab === id ? "page" : "false"}">${svg(ic)}<span>${label}</span></button>`).join("");
  $("#tabsWide").innerHTML = h; $("#tabsBottom").innerHTML = h;
  const s = src(); $("#srcName").textContent = s ? s.name : "Set up"; $("#srcPill").classList.toggle("is-alt", !!s && s.id !== "default");
}
function emptyState(title, text, icon = "search", err = false) { return `<div class="empty${err ? " is-error" : ""}"><div class="ctw-empty-art" aria-hidden="true">${svg(icon)}</div><h3>${esc(title)}</h3><p>${text}</p></div>`; }
function render() {
  drawTabs();
  const v = $("#view"); v.innerHTML = "";
  if (!cfg) return renderSetup(v);
  if (!D) { v.innerHTML = emptyState("Loading " + esc(src().name), "Reading the playlist. Big playlists take a few seconds the first time; after that it opens from this browser's cache."); return; }
  ({ home: vHome, guide: vGuide, ondemand: vVod, sports: vSports, favorites: vFavs, search: vSearch }[tab] || vHome)(v);
}
const CATCHIPS = [["all", "All"], ["sports", "Sports"], ["news", "News"], ["movies", "Movies"], ["kids", "Kids"], ["ent", "Entertainment"], ["docs", "Docs"], ["music", "Music"], ["local", "Local"], ["247", "24/7"], ["intl", "International"]];

const chanGrid = () => innerWidth >= 1024 ? { minW: 400, gap: 16, pad: 32, ratio: 0, extra: 88 } : null;
function listChannels(sc, list) {
  const g = chanGrid();
  if (g) sc.classList.add("ctw-cards");
  vlist(sc, { count: list.length, rowH: 72, render: (i, st) => chRow(list[i], st), grid: g || undefined });
}
function vHome(v) {
  const last = LS.get("last." + src().id, null); const li = last && findItem(last.k);
  let top = "";
  if (li) top += `<div class="hero" data-k="${esc(last.k)}" tabindex="0" role="button"><span class="tbtn main" style="width:48px;height:48px">${svg("play")}</span><div class="rtext"><div class="ct-h2" style="margin:0">Continue watching</div><div class="rtitle">${esc(li.n)}</div></div></div>`;
  const fl = favs().map(findItem).filter(Boolean).slice(0, 20);
  if (fl.length) {
    const gutter = innerWidth >= 1024 ? 32 : innerWidth >= 600 ? 24 : 16;
    const cap = innerWidth >= 1024 ? 1600 : innerWidth >= 600 ? 720 : innerWidth - 2 * gutter;
    const inner = Math.min(innerWidth - 2 * gutter, cap);
    const cardW = innerWidth < 600 ? 240 : 296;
    const slots = Math.max(1, Math.floor((inner + 16) / (cardW + 16)));
    const hint = fl.length < slots ? `<div class="ctw-rail-hint" aria-hidden="true">Star a channel to pin it here</div>` : "";
    top += `<div class="pad" style="padding-bottom:0"><div class="ct-h2" style="margin:0 0 8px">Favorites</div></div><div class="ctw-fade-x"><div class="strip">${fl.map((o) => `<button class="card" data-k="${esc(o.k)}"><div class="rtitle">${esc(o.n)}</div><div class="rsub">${esc((o.k[0] === "l" && nowProg(o)?.[2]) || o.g || "")}</div></button>`).join("")}${hint}</div></div>`;
  }
  const list = homeCat === "all" ? D.live : D.live.filter((c) => c.cat === homeCat);
  v.innerHTML = top + `<div class="ctw-fade-x"><div class="chips">${CATCHIPS.map(([id, l]) => `<button class="ct-chip${homeCat === id ? " is-selected" : ""}" data-cat="${id}">${l}</button>`).join("")}</div></div><div class="scroll" id="sc"></div>`;
  if (!list.length) $("#sc").innerHTML = emptyState("No channels here", "Try another category or refresh.", "guide");
  else listChannels($("#sc"), list);
  v._list = list;
}
function vGuide(v) {
  const now = Date.now();
  const list = D.live.filter((c) => progsOf(c));
  if (!list.length) { v.innerHTML = emptyState("No guide info yet", D.gts ? "The guide loaded but none of its channels matched this playlist." : "The guide is still loading, or this source has no guide link. Tap refresh to load it.", "guide"); return; }
  const narrow = innerWidth < 700, ppm = narrow ? 4 : 6, chw = innerWidth >= 1024 ? 240 : (narrow ? 120 : 200), rh = 64;
  const t0 = Math.floor(now / 1800e3) * 1800e3 - 1800e3, span = 6 * 3600e3, W = chw + (span / 60e3) * ppm;
  v.innerHTML = `<div class="guide" id="sc" style="--gch:${chw}px;--grh:${rh}px"><div class="ghead" style="width:${W}px"><div class="gcorner">${new Date(now).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}</div>${Array.from({ length: span / 1800e3 }, (_, i) => `<div class="gt" style="left:${chw + i * 30 * ppm}px;width:${30 * ppm}px">${hhmm(t0 + i * 1800e3)}</div>`).join("")}</div></div>`;
  const sc = $("#sc"); const nowX = chw + ((now - t0) / 60e3) * ppm;
  const inner = vlist(sc, { count: list.length, rowH: rh, render: (i, st) => {
    const c = list[i]; let cells = "";
    for (const p of progsOf(c)) {
      if (p[1] <= t0 || p[0] >= t0 + span) continue;
      const a = Math.max(p[0], t0), b = Math.min(p[1], t0 + span), x = chw + ((a - t0) / 60e3) * ppm, w = Math.max(2, ((b - a) / 60e3) * ppm - 3);
      cells += `<div class="gp${p[0] <= now && now < p[1] ? " is-now" : ""}" style="left:${x}px;width:${w}px" data-k="${esc(c.k)}" title="${esc(p[2])} · ${hhmm(p[0])}–${hhmm(p[1])}${p[3] ? "\n" + esc(p[3]) : ""}"><b>${esc(p[2])}</b><small>${hhmm(p[0])}</small></div>`;
    }
    return `<div class="grow" style="${st};width:${W}px"><div class="gch" data-k="${esc(c.k)}" tabindex="0" role="button"><span>${esc(c.n)}</span></div>${cells}</div>`;
  } });
  const inn = sc.querySelector(".vinner"); inn.style.width = W + "px";
  const line = document.createElement("div"); line.className = "gnow"; line.style.cssText = `left:${nowX}px;height:${list.length * rh}px`; inn.appendChild(line);
  const keep = inn.innerHTML; void keep; // the now-line is re-added after each redraw:
  const mo = new MutationObserver(() => { if (!inn.contains(line)) inn.appendChild(line); }); mo.observe(inn, { childList: true });
  sc.scrollLeft = Math.max(0, nowX - chw - 60 * ppm);
}

// ---------- sort (movies + shows): the orders are built in the parse worker over the WHOLE catalog (D.ord), the page only indexes into them ----------
const SORTS = [["recent", "Recently added", "Added"], ["title-asc", "Title A–Z", "A–Z"], ["title-desc", "Title Z–A", "Z–A"], ["year-new", "Year, newest first", "Newest"], ["year-old", "Year, oldest first", "Oldest"], ["genre", "Genre / category", "Genre"], ["rating", "Rating, highest first", "Rating"]];
const SORT_V = 1; // bump to reset everyone's remembered sort
const ordOf = (kind) => (D && D.ord && D.ord.v === 1 ? D.ord[kind === "movies" ? "m" : "s"] : null);
const sortOk = (kind, id) => SORTS.some((s) => s[0] === id) && (id === "recent" || (!!ordOf(kind) && (id !== "rating" || !!ordOf(kind).rating)));
function sortOf(kind) { const s = LS.get("vodsort", null); const id = s && s.v === SORT_V && s[kind === "movies" ? "m" : "s"]; return id && sortOk(kind, id) ? id : "recent"; }
function setSort(kind, id) { const s = LS.get("vodsort", null); const cur = s && s.v === SORT_V ? s : { v: SORT_V }; cur[kind === "movies" ? "m" : "s"] = id; cur.v = SORT_V; LS.set("vodsort", cur); }
function sortedView(kind, id) {
  const list = kind === "movies" ? D.movies : D.shows, n = list.length, o = ordOf(kind);
  const base = o && { "title-asc": o.title, "title-desc": o.title, "year-new": o.yearNew, "year-old": o.yearOld, genre: o.genre, rating: o.rating }[id];
  if (!base) return { n, id: "recent", ix: (i) => i, at: (i) => list[i] };
  const ix = id === "title-desc" ? (i) => base[n - 1 - i] : (i) => base[i];
  return { n, id, ix, at: (i) => list[ix(i)] };
}
const yearOf = (o) => (o.y != null ? o.y : +((String(o.n || "").match(/[\s(]((?:19|20)\d{2})\)?\s*$/) || [])[1] || 0));
const genreOf = (o) => String(o.g || "").replace(/^(?:movies?|films?|vod|series|shows?|tv)\s*[|:>\/-]+\s*/i, "").trim();
function sortLabel(o, id, i, n) {
  if (id === "title-asc" || id === "title-desc") { const c = String(o.n || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/^[^A-Za-z0-9]+/, "").charAt(0).toUpperCase(); return /[A-Z]/.test(c) ? c : "#"; }
  if (id === "year-new" || id === "year-old") return yearOf(o) || "No year";
  if (id === "genre") return genreOf(o) || "Other";
  if (id === "rating") return o.r ? o.r.toFixed(1) + " ★" : "Unrated";
  return `${fmtN(i + 1)} / ${fmtN(n)}`;
}
function sortSheet() {
  const kind = vodKind, cur = sortOf(kind);
  const opts = SORTS.filter((s) => sortOk(kind, s[0]));
  openSheet(`<div class="ct-h2" style="margin:0 0 8px">Sort ${kind}</div><div class="ctw-sortlist" role="radiogroup" aria-label="Sort ${kind}">${opts.map(([id, l]) => `<button class="ctw-sortopt${id === cur ? " is-on" : ""}" role="radio" aria-checked="${id === cur}" data-sortpick="${id}"><span>${l}</span>${id === cur ? svg("check") : ""}</button>`).join("")}</div><p class="note">Sorts the whole catalog, not just what is on screen. Year is read from the title, like “(2019)”, when the playlist has no year field. Rating shows only when the playlist carries one.</p>`);
  const on = $("#sheet [aria-checked=true]"); if (on) on.focus();
}
function vVod(v) {
  const id = sortOf(vodKind), view = sortedView(vodKind, id); const sl = SORTS.find((s) => s[0] === view.id);
  const cn = (n) => n >= 10000 ? Math.round(n / 1000) + "k" : n >= 1000 ? (Math.round(n / 100) / 10) + "k" : String(n);
  const chipN = (n) => `<span class="ctw-n-full">${fmtN(n)}</span><span class="ctw-n-short">${cn(n)}</span>`;
  v.innerHTML = `<div class="ctw-vodbar"><div class="ctw-fade-x"><div class="chips"><button class="ct-chip${vodKind === "movies" ? " is-selected" : ""}" data-vod="movies">Movies · ${chipN(D.movies.length)}</button><button class="ct-chip${vodKind === "shows" ? " is-selected" : ""}" data-vod="shows">Shows · ${chipN(D.shows.length)}</button></div></div><button class="ct-chip ctw-sort" data-sort="1" aria-haspopup="dialog" aria-label="Sort ${vodKind}: ${sl[1]}">${svg("sort")}<span class="ctw-sort-l">Sort: ${sl[1]}</span><span class="ctw-sort-s">${sl[2]}</span></button></div><div class="scroll" id="sc"></div>`;
  if (!view.n) { $("#sc").innerHTML = emptyState("Nothing on demand", "This source has no " + vodKind + ".", "vod"); return; }
  vlist($("#sc"), { count: view.n, render: (i, st) => vodTile(view.at(i), st), label: (i, n) => sortLabel(view.at(i), view.id, i, n), grid: { minW: innerWidth < 1024 ? 140 : 176, gap: innerWidth < 1024 ? 12 : 16, pad: innerWidth < 1024 ? 16 : 32, ratio: 1.5, extra: 44 } });
}
function sportsList() {
  const now = Date.now(); const rx = /\s(?:vs\.?|v\.?|@|at)\s/i;
  const live = [], rest = [];
  for (const c of D.live) {
    if (c.cat !== "sports") continue;
    const np = nowProg(c, now);
    if ((c.ev && !/no event|offline/i.test(c.n)) || (np && (rx.test(" " + np[2] + " ") || /live/i.test(np[2]) || /sport/i.test(np[4] || "")))) live.push(c); else rest.push(c);
  }
  return { live, rest };
}
function eventCard(c, style) {
  const np = nowProg(c);
  const title = np ? np[2] : c.n;
  const sub = np ? `${esc(c.n)} · until ${hhmm(np[1])}` : esc(c.g || "");
  const bar = np ? `<div class="nowbar"><i style="width:${Math.round(100 * (Date.now() - np[0]) / (np[1] - np[0]))}%"></i></div>` : "";
  return `<div class="row ctw-event" style="${style}" data-k="${esc(c.k)}" tabindex="0" role="button"><div class="rtitle">${esc(title)}</div><div class="rsub">${sub}</div>${bar}${star(c.k)}</div>`;
}
function vSports(v) {
  const { live, rest } = sportsList();
  v.innerHTML = `<div class="pad" style="padding-bottom:0;flex:none"><div class="ct-h2" style="margin:0">Live now · ${fmtN(live.length)}</div><div class="note">Games and events on right now, then every other sports channel (${fmtN(rest.length)}).</div></div><div class="scroll" id="sc" style="margin-top:8px"></div>`;
  if (!live.length && !rest.length) { $("#sc").innerHTML = emptyState("No sports channels", "This source has no sports channels.", "sports"); return; }
  const sc = $("#sc");
  const pad = innerWidth >= 1024 ? 32 : 16;
  if (live.length) {
    const box = document.createElement("div"); box.className = "ctw-events"; box.id = "scLive"; sc.appendChild(box);
    vlist(sc, { mount: box, count: live.length, rowH: 120, grid: { minW: 320, gap: 16, pad, ratio: 0, extra: 120 }, render: (i, st) => eventCard(live[i], st) });
  }
  if (rest.length) {
    const box = document.createElement("div"); box.className = "ctw-cards"; box.id = "scRest"; sc.appendChild(box);
    const g = chanGrid();
    vlist(sc, { mount: box, count: rest.length, rowH: 72, grid: g || undefined, render: (i, st) => chRow(rest[i], st) });
  }
}
function vFavs(v) {
  const list = favs().map(findItem).filter(Boolean);
  v.innerHTML = `<div class="pad" style="padding-bottom:0;flex:none"><div class="ct-h2" style="margin:0">Favorites · ${esc(src().name)}</div><div class="note">Each source keeps its own favorites.</div></div><div class="scroll" id="sc" style="margin-top:8px"></div>`;
  if (!list.length) { $("#sc").innerHTML = emptyState("No favorites yet", "Tap the star on any channel, movie or show.", "fav"); return; }
  const g = chanGrid(); if (g) $("#sc").classList.add("ctw-cards");
  vlist($("#sc"), { count: list.length, rowH: 72, grid: g || undefined, render: (i, st) => list[i].k[0] === "l" ? chRow(list[i], st) : `<div class="row" style="${st}" data-k="${esc(list[i].k)}" tabindex="0" role="button"><span class="mono-tile">${tileImg(list[i])}</span><div class="rtext"><div class="rtitle">${esc(list[i].n)}</div><div class="rsub">${list[i].eps ? "Show" : "Movie"}</div></div>${star(list[i].k)}</div>` });
}
const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]+/g, " ");

// ---------- search (catalog lives in the worker; a seq number means the newest query always wins, even if an older reply arrives last) ----------
let searchSeq = 0, searchBound = 0, searchReady = Promise.resolve();
function bindSearchCat() {
  if (!D || searchBound === D.ts) return;
  searchBound = D.ts;
  // slim copies only (no stream URLs) so search can run off the main thread
  const slim = {
    live: D.live.map((c) => ({ k: c.k, n: c.n, g: c.g, l: c.l, no: c.no })),
    movies: D.movies.map((m) => ({ k: m.k, n: m.n, y: m.y, g: m.g, l: m.l })),
    shows: D.shows.map((s) => ({ k: s.k, n: s.n, g: s.g, l: s.l })),
  };
  searchReady = work({ cmd: "loadSearch", ...slim }).catch(() => {});
}
function applySearch(m) {
  if (tab !== "search" || !$("#sc")) return;
  if (m.seq !== searchSeq || String(m.q) !== String(query)) return; // stale reply, drop it
  const head = $("#sHead");
  if (head) {
    head.hidden = !query.trim();
    head.dataset.q = query;
    head.dataset.movies = String(m.movieYears || 0);
    head.dataset.n = String(m.n || 0);
    head.dataset.ready = "1";
    const y = m.movieYears || 0;
    head.textContent = y ? `Results for \u201C${query}\u201D \u00b7 ${fmtN(y)} movies` : `Results for \u201C${query}\u201D \u00b7 ${fmtN(m.n || 0)} matches`;
  }
  const sc = $("#sc"); sc.innerHTML = ""; sc._segs = [];
  const items = m.items || [];
  if (!items.length) { sc.innerHTML = emptyState("No matches", `Nothing matched \u201C${esc(query)}\u201D. Try fewer words.`); return; }
  vlist(sc, { count: items.length, rowH: 72, render: (i, st) => {
    const it = items[i], o = findItem(it.k); if (!o) return "";
    if (it.kind === "l") return chRow(o, st);
    const sub = it.kind === "m" ? "Movie" + (o.y ? " \u00b7 " + o.y : "") : "Show \u00b7 " + ((o.eps && o.eps.length) || 0) + " episodes";
    return `<div class="row" style="${st}" data-k="${esc(o.k)}" tabindex="0" role="button"><span class="mono-tile">${tileImg(o)}</span><div class="rtext"><div class="rtitle">${esc(o.n)}</div><div class="rsub">${sub}</div></div>${star(o.k)}</div>`;
  }, label: (i, n) => `${fmtN(i + 1)} / ${fmtN(n)}` });
}

let searchT = 0;
function vSearch(v) {
  bindSearchCat();
  v.innerHTML = `<label class="sbox">${svg("search")}<input id="q" type="search" placeholder="Channels, movies, shows" value="${esc(query)}" autocomplete="off" aria-label="Search"></label><div id="sHead" class="shead" hidden></div><div class="scroll" id="sc" style="margin-top:8px"></div>`;
  const run = () => {
    const box = $("#q"); query = box ? box.value : query; // always read the live field, never a stale closure
    const seq = ++searchSeq;
    const head = $("#sHead"); const sc = $("#sc");
    if (head) { head.dataset.ready = "0"; head.dataset.q = query; head.hidden = !query.trim(); if (query.trim()) head.textContent = `Results for \u201C${query}\u201D`; }
    if (!query.trim()) { if (head) head.hidden = true; sc.innerHTML = ""; sc._segs = []; sc.innerHTML = emptyState("Search " + esc(src().name), `${fmtN(D.live.length)} channels, ${fmtN(D.movies.length)} movies and ${fmtN(D.shows.length)} shows.`); return; }
    const q = query, s = seq;
    searchReady.then(() => { if (s !== searchSeq) return; worker.postMessage({ cmd: "search", q, seq: s }); });
  };
  const box = $("#q");
  box.oninput = () => { query = box.value; if ($("#sHead") && query.trim()) { $("#sHead").hidden = false; $("#sHead").dataset.q = query; $("#sHead").dataset.ready = "0"; $("#sHead").textContent = `Results for \u201C${query}\u201D`; } clearTimeout(searchT); searchT = setTimeout(run, 150); };
  run(); if (innerWidth >= 700) box.focus();
}

// ---------- setup + settings ----------
function renderSetup(v) {
  v.innerHTML = `<div class="setup"><div class="ct-h2">Set up this browser</div><p class="note">Nothing is stored on this site. What you type here stays in this browser only.</p>
  <div class="seg"><button class="ct-chip is-selected" data-mode="backend">CHOOB TUBE backend</button><button class="ct-chip" data-mode="url">My own playlist</button></div>
  <form id="fBackend"><label class="field"><span>Backend URL</span><input name="backend" type="url" required placeholder="https://….workers.dev" autocomplete="off"></label>
  <label class="field"><span>Device PIN</span><input name="pin" type="password" required autocomplete="off" inputmode="numeric"></label>
  <label class="field"><span>Name this browser</span><input name="device" value="Web browser" maxlength="60"></label><div class="err" id="sErr"></div>
  <div class="ct-actions"><button class="ct-btn ct-btn--primary" type="submit">Sign in</button></div></form>
  <form id="fUrl" hidden><label class="field"><span>Source name</span><input name="name" required value="My source" maxlength="40"></label><label class="field"><span>M3U playlist link</span><input name="m3u" type="url" required autocomplete="off"></label>
  <label class="field"><span>Guide (XMLTV) link, optional</span><input name="epg" type="url" autocomplete="off"></label><p class="note">Links must be https and allow browser access (CORS), or the browser blocks them.</p>
  <div class="ct-actions"><button class="ct-btn ct-btn--primary" type="submit">Start</button></div></form></div>`;
  v.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => { v.querySelectorAll("[data-mode]").forEach((x) => x.classList.toggle("is-selected", x === b)); $("#fBackend").hidden = b.dataset.mode !== "backend"; $("#fUrl").hidden = b.dataset.mode !== "url"; }));
  $("#fBackend").onsubmit = async (e) => { e.preventDefault(); const f = new FormData(e.target); $("#sErr").textContent = "Signing in…"; try { await signIn(String(f.get("backend")).trim(), String(f.get("pin")), String(f.get("device"))); } catch (er) { $("#sErr").textContent = er.message; } };
  $("#fUrl").onsubmit = (e) => { e.preventDefault(); const f = new FormData(e.target); cfg = { sources: [{ id: "u" + Date.now().toString(36), name: String(f.get("name")), kind: "url", m3u: String(f.get("m3u")).trim(), epg: String(f.get("epg")).trim() }] }; cfg.active = cfg.sources[0].id; saveCfg(); loadSource(); };
}
async function signIn(backend, pin, device) {
  const r = await fetch(backend.replace(/\/+$/, "") + "/v1/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pin, device }) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "sign-in failed (" + r.status + ")");
  const old = cfg || { sources: [] };
  cfg = { ...old, backend, token: j.token, device: j.device, sources: [{ id: "default", name: "Default", kind: "backend" }, ...old.sources.filter((s) => s.id !== "default")] };
  cfg.active = "default"; saveCfg(); closeSheet(); loadSource();
}
function openSheet(html) { const s = $("#sheet"); s.innerHTML = `<div class="sbody" role="dialog" aria-modal="true">${html}</div>`; s.hidden = false; s.onclick = (e) => { if (e.target === s) closeSheet(); }; const f = s.querySelector("button,input"); f && f.focus(); }
function closeSheet() { $("#sheet").hidden = true; $("#sheet").innerHTML = ""; }
function sourceMenu() {
  if (!cfg) return;
  openSheet(`<h2>Source</h2>${cfg.sources.map((s) => `<div class="mrow"><div class="rtext" data-pick="${esc(s.id)}" tabindex="0" role="button"><div class="rtitle">${s.id === cfg.active ? "● " : ""}${esc(s.name)}</div><div class="rsub">${s.kind === "backend" ? "CHOOB TUBE backend" : "Own playlist link"}</div></div></div>`).join("")}
  <div class="ct-actions" style="margin-top:16px"><button class="ct-btn ct-btn--secondary" id="addSrc">Add a source</button></div>`);
  $("#sheet").querySelectorAll("[data-pick]").forEach((el) => (el.onclick = el.onkeydown = (e) => { if (e.type === "keydown" && e.key !== "Enter") return; cfg.active = el.dataset.pick; saveCfg(); closeSheet(); query = ""; loadSource(); }));
  $("#addSrc").onclick = addSourceSheet;
}
function addSourceSheet() {
  openSheet(`<h2>Add a source</h2><form id="fAdd"><label class="field"><span>Name</span><input name="name" required maxlength="40"></label><label class="field"><span>M3U playlist link</span><input name="m3u" type="url" required autocomplete="off"></label><label class="field"><span>Guide (XMLTV) link, optional</span><input name="epg" type="url" autocomplete="off"></label><p class="note">Stays in this browser only. Each source keeps its own favorites.</p><div class="ct-actions"><button class="ct-btn ct-btn--primary" type="submit">Add</button><button class="ct-btn ct-btn--ghost" type="button" id="cx">Cancel</button></div></form>`);
  $("#cx").onclick = closeSheet;
  $("#fAdd").onsubmit = (e) => { e.preventDefault(); const f = new FormData(e.target); const s = { id: "u" + Date.now().toString(36), name: String(f.get("name")), kind: "url", m3u: String(f.get("m3u")).trim(), epg: String(f.get("epg")).trim() }; cfg.sources.push(s); cfg.active = s.id; saveCfg(); closeSheet(); loadSource(); };
}
function settingsSheet() {
  const s = cfg && src();
  openSheet(`<h2>Settings</h2>
  ${cfg && cfg.token ? `<div class="mrow"><div class="rtext"><div class="rtitle">Signed in as ${esc(cfg.device?.name || "this browser")}</div><div class="rsub">${esc(cfg.backend)}</div></div><button class="ct-btn ct-btn--secondary" id="signOut">Sign out</button></div>` : `<div class="mrow"><div class="rtext"><div class="rtitle">Not signed in to a backend</div></div><button class="ct-btn ct-btn--secondary" id="signInB">Sign in</button></div>`}
  ${cfg ? `<div class="ct-h2">Sources</div>${cfg.sources.map((x) => `<div class="mrow"><div class="rtext"><div class="rtitle">${esc(x.name)}</div><div class="rsub">${x.kind === "backend" ? "Backend" : "Own link"} · ${LS.get("fav." + x.id, []).length} favorites</div></div>${x.id !== "default" ? `<button class="ct-btn ct-btn--ghost" data-del="${esc(x.id)}">Remove</button>` : ""}</div>`).join("")}<div class="ct-actions" style="margin-top:12px"><button class="ct-btn ct-btn--secondary" id="addSrc2">Add a source</button></div>` : ""}
  <div class="ct-h2">This browser</div>
  ${s && D ? `<p class="note">${esc(s.name)}: ${fmtN(D.live.length)} channels, ${fmtN(D.movies.length)} movies, ${fmtN(D.shows.length)} shows. Playlist read ${D.ts ? new Date(D.ts).toLocaleString() : "never"}, guide read ${D.gts ? new Date(D.gts).toLocaleString() : "never"}. Refreshes when you open the app after ${cfg.sources.length && s.kind === "backend" ? "the backend's refresh window" : "24 hours"}, or with the refresh button. No timers.</p>` : ""}
  <div class="ct-actions"><button class="ct-btn ct-btn--secondary" id="clr">Clear cached playlists</button><button class="ct-btn ct-btn--ghost" id="cx">Close</button></div>
  <p class="note" style="text-align:center">CHOOB TUBE WEB v${VERSION} · Keys: Space play/pause · ←/→ 10 s · J/L 30 s · ↑/↓ or wheel volume · M mute · F fullscreen · Esc close</p>`);
  $("#cx").onclick = closeSheet;
  $("#clr").onclick = async () => { await idb.clear(); closeSheet(); if (cfg) loadSource(true); };
  const so = $("#signOut"); if (so) so.onclick = () => { cfg.token = ""; cfg.sources = cfg.sources.filter((x) => x.id !== "default"); if (!cfg.sources.length) { cfg = null; LS.del("cfg"); } else { cfg.active = cfg.sources[0].id; saveCfg(); } closeSheet(); D = null; cfg ? loadSource() : render(); };
  const si = $("#signInB"); if (si) si.onclick = () => { closeSheet(); openSheet(`<h2>Sign in</h2><form id="fB"><label class="field"><span>Backend URL</span><input name="backend" type="url" required autocomplete="off"></label><label class="field"><span>Device PIN</span><input name="pin" type="password" required autocomplete="off"></label><div class="err" id="sErr"></div><div class="ct-actions"><button class="ct-btn ct-btn--primary">Sign in</button></div></form>`); $("#fB").onsubmit = async (e) => { e.preventDefault(); const f = new FormData(e.target); try { await signIn(String(f.get("backend")).trim(), String(f.get("pin")), "Web browser"); } catch (er) { $("#sErr").textContent = er.message; } }; };
  const a2 = $("#addSrc2"); if (a2) a2.onclick = addSourceSheet;
  $("#sheet").querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => { const id = b.dataset.del; cfg.sources = cfg.sources.filter((x) => x.id !== id); LS.del("fav." + id); LS.del("last." + id); await idb.del("cat:" + id); await idb.del("epg:" + id); if (cfg.active === id) cfg.active = cfg.sources[0]?.id; if (!cfg.sources.length) { cfg = null; LS.del("cfg"); } else saveCfg(); closeSheet(); cfg ? loadSource() : render(); }));
}
function showSheet(sh) {
  openSheet(`<h2>${esc(sh.n)}</h2><div class="mrow"><div class="rtext"><div class="rsub">${sh.eps.length} episodes</div></div>${star(sh.k)}</div>${sh.eps.map((e) => `<div class="mrow"><div class="rtext" data-ep="${esc(e.k)}" tabindex="0" role="button"><div class="rtitle">${e.s ? `S${e.s} E${e.e}` : "Episode " + e.e}</div><div class="rsub">${esc(e.n)}</div></div></div>`).join("")}<div class="ct-actions" style="margin-top:12px"><button class="ct-btn ct-btn--ghost" id="cx">Close</button></div>`);
  $("#cx").onclick = closeSheet;
  $("#sheet").querySelectorAll("[data-ep]").forEach((el) => (el.onclick = () => { const e = sh.eps.find((x) => x.k === el.dataset.ep); closeSheet(); play({ ...e, show: sh, n: sh.n + (e.s ? ` S${e.s}E${e.e}` : "") }); }));
}

// ---------- player ----------
const P = { item: null, hls: null, ts: null, idleT: 0, hudT: 0, drag: false, live: false };
const video = $("#video");
function openItem(k) {
  const o = findItem(k); if (!o) return;
  if (o.eps) return showSheet(o);
  play(o);
}
function play(o) {
  stopPlayback();
  P.item = o; P.live = o.k.startsWith("l:");
  const url = P.live ? o.src[0] : o.u;
  $("#player").hidden = false; $("#pTitle").textContent = o.n;
  const np = P.live ? nowProg(o) : null; $("#pSub").textContent = np ? `${np[2]} · ${hhmm(np[0])}–${hhmm(np[1])}` : (o.g || "");
  $("#pFav").innerHTML = svg("fav"); $("#pFav").classList.toggle("is-on", favs().includes(o.eps ? o.k : (o.show ? o.show.k : o.k)));
  $("#pLive").hidden = !P.live; msg("");
  LS.set("last." + src().id, { k: o.show ? o.show.k : o.k, ts: Date.now() });
  const su = streamUrl(url); const path = url.split("?")[0].toLowerCase();
  video.muted = LS.get("muted", false); video.volume = LS.get("vol", 1);
  if (/\.m3u8$/.test(path)) {
    if (window.Hls && Hls.isSupported()) { P.hls = new Hls({ enableWorker: true, lowLatencyMode: false }); P.hls.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) msg("Couldn't play this one (" + (d.details || "error") + ")."); }); P.hls.loadSource(su); P.hls.attachMedia(video); }
    else video.src = su;
  } else if ((/\.ts$/.test(path) || (P.live && !/\.(mp4|mkv|webm|mov|avi)$/.test(path))) && window.mpegts && mpegts.isSupported()) {
    P.ts = mpegts.createPlayer({ type: "mpegts", isLive: P.live, url: su }, { enableWorker: true, liveBufferLatencyChasing: false, lazyLoad: false });
    P.ts.on(mpegts.Events.ERROR, (t, d) => msg("Couldn't play this one (" + (d || t) + ")."));
    P.ts.attachMediaElement(video); P.ts.load();
  } else {
    if (/\.mkv$/.test(path)) msg("MKV files may not play in every browser. Trying anyway…");
    video.src = su;
  }
  if (!P.live) { const pr = LS.get("prog." + src().id, {})[o.k]; if (pr && pr.pos > 30) video.addEventListener("loadedmetadata", () => { if (pr.pos < video.duration - 30) video.currentTime = pr.pos; }, { once: true }); }
  video.play().catch(() => {});
  wake(); updIcons();
}
function stopPlayback() {
  saveProgress();
  if (P.hls) { P.hls.destroy(); P.hls = null; }
  if (P.ts) { try { P.ts.pause(); P.ts.unload(); P.ts.detachMediaElement(); P.ts.destroy(); } catch {} P.ts = null; }
  video.removeAttribute("src"); video.load();
}
function closePlayer() { stopPlayback(); P.item = null; $("#player").hidden = true; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); if (tab === "home") render(); }
function saveProgress() {
  if (!P.item || P.live || !isFinite(video.duration) || !video.currentTime) return;
  const all = LS.get("prog." + src().id, {}); all[P.item.k] = { pos: video.currentTime, dur: video.duration, ts: Date.now() }; LS.set("prog." + src().id, all);
}
const msg = (t) => { const m = $("#pMsg"); m.hidden = !t; m.textContent = t; };
const fmtT = (s) => { if (!isFinite(s)) return "LIVE"; s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); };
function range() { // seekable window: VOD = [0,duration]; live = what's buffered
  if (isFinite(video.duration) && video.duration > 0 && !P.live) return [0, video.duration];
  const s = video.seekable; if (s && s.length) return [s.start(0), s.end(s.length - 1)];
  const b = video.buffered; if (b && b.length) return [b.start(0), b.end(b.length - 1)];
  return [0, 0];
}
function updBar() {
  const [a, b] = range(); const d = b - a; const t = video.currentTime;
  const f = d > 0 ? Math.min(1, Math.max(0, (t - a) / d)) : 0;
  let bufEnd = 0; const bb = video.buffered; if (bb.length) bufEnd = bb.end(bb.length - 1);
  $("#pFill").style.width = f * 100 + "%"; $("#pKnob").style.left = f * 100 + "%"; $("#pBuf").style.width = (d > 0 ? Math.min(1, (bufEnd - a) / d) : 0) * 100 + "%";
  $("#pTime").textContent = P.live ? `${fmtT(t - a)} / ${fmtT(d)} buffered` : `${fmtT(t)} / ${fmtT(video.duration)}`;
}
function seekTo(t) { const [a, b] = range(); if (b <= a) return; video.currentTime = Math.min(b - 0.5, Math.max(a, t)); updBar(); }
function jump(s) { seekTo(video.currentTime + s); hud((s > 0 ? "+" : "−") + Math.abs(s) + " s"); }
function setVol(v) { video.volume = Math.min(1, Math.max(0, v)); if (video.volume > 0) video.muted = false; LS.set("vol", video.volume); LS.set("muted", video.muted); hud("Volume " + Math.round(video.volume * 100) + "%"); updIcons(); }
function toggleMute() { video.muted = !video.muted; LS.set("muted", video.muted); hud(video.muted ? "Muted" : "Sound on"); updIcons(); }
function togglePlay() { if (video.paused) video.play().catch(() => {}); else video.pause(); }
function toggleFull() { const el = $("#player"); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else el.requestFullscreen && el.requestFullscreen().catch(() => {}); }
function hud(t) { const h = $("#pHud"); h.textContent = t; h.hidden = false; clearTimeout(P.hudT); P.hudT = setTimeout(() => (h.hidden = true), 900); }
function wake() { const p = $("#player"); p.classList.remove("is-idle"); clearTimeout(P.idleT); P.idleT = setTimeout(() => { if (!video.paused && !P.drag) p.classList.add("is-idle"); }, 3500); }
function updIcons() {
  $("#pPlay").innerHTML = svg(video.paused ? "play" : "pause"); $("#pMute").innerHTML = svg(video.muted || video.volume === 0 ? "mute" : "vol");
  $("#pFull").innerHTML = svg(document.fullscreenElement ? "exitfull" : "full");
  const vol = video.muted ? 0 : video.volume;
  $("#pVol").value = vol;
  $("#pVol").style.setProperty("--ctw-vol", (vol * 100) + "%");
}
function barFrac(e) { const r = $("#pBar").getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); }
function initPlayer() {
  $("#pClose").innerHTML = svg("close");
  $("#pBack").innerHTML = svg("back");
  $("#pFwd").innerHTML = svg("fwd");
  $("#pFwd").classList.add("fwd");
  $("#pClose").onclick = closePlayer; $("#pBack").onclick = () => jump(-30); $("#pFwd").onclick = () => jump(30); $("#pPlay").onclick = togglePlay;
  $("#pMute").onclick = toggleMute; $("#pFull").onclick = toggleFull; $("#pVol").oninput = (e) => setVol(+e.target.value);
  $("#pFav").onclick = () => P.item && toggleFav(P.item.show ? P.item.show.k : P.item.k);
  ["play", "pause", "volumechange"].forEach((ev) => video.addEventListener(ev, () => { updIcons(); wake(); }));
  ["timeupdate", "progress", "durationchange", "seeked"].forEach((ev) => video.addEventListener(ev, updBar));
  video.addEventListener("playing", () => msg(""));
  video.addEventListener("error", () => msg("Couldn't play this one."));
  video.addEventListener("pause", saveProgress);
  document.addEventListener("fullscreenchange", updIcons);
  const ov = $("#pOverlay");
  ov.addEventListener("click", (e) => { if (e.target === ov || e.target.classList.contains("pmid")) { if ($("#player").classList.contains("is-idle")) wake(); else togglePlay(); } });
  ov.addEventListener("dblclick", (e) => { if (e.target === ov || e.target.classList.contains("pmid")) toggleFull(); });
  $("#player").addEventListener("pointermove", wake);
  $("#player").addEventListener("wheel", (e) => { e.preventDefault(); setVol(video.volume + (e.deltaY < 0 ? 0.05 : -0.05)); wake(); }, { passive: false });
  const bar = $("#pBar"), tip = $("#pTip");
  bar.addEventListener("pointerdown", (e) => { P.drag = true; bar.setPointerCapture(e.pointerId); const [a, b] = range(); seekTo(a + barFrac(e) * (b - a)); });
  bar.addEventListener("pointermove", (e) => { const [a, b] = range(); const f = barFrac(e); tip.hidden = false; tip.style.left = f * 100 + "%"; tip.textContent = fmtT(P.live ? f * (b - a) : a + f * (b - a)); if (P.drag) seekTo(a + f * (b - a)); });
  bar.addEventListener("pointerup", () => { P.drag = false; wake(); });
  bar.addEventListener("pointerleave", () => { tip.hidden = true; });
  bar.addEventListener("keydown", (e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.stopPropagation(); e.preventDefault(); jump(e.key === "ArrowLeft" ? -10 : 10); } });
}
document.addEventListener("keydown", (e) => {
  if ($("#player").hidden) { if (e.key === "Escape" && !$("#sheet").hidden) closeSheet(); return; }
  if (e.target.tagName === "INPUT" && e.target.type !== "range") return;
  const k = e.key; let done = true;
  if (k === " " || k === "k" || k === "K") togglePlay();
  else if (k === "ArrowLeft") jump(-10); else if (k === "ArrowRight") jump(10);
  else if (k === "j" || k === "J") jump(-30); else if (k === "l" || k === "L") jump(30);
  else if (k === "ArrowUp") setVol(video.volume + 0.05); else if (k === "ArrowDown") setVol(video.volume - 0.05);
  else if (k === "m" || k === "M") toggleMute(); else if (k === "f" || k === "F") toggleFull();
  else if (k === "Escape") { if (!document.fullscreenElement) closePlayer(); }
  else done = false;
  if (done) { e.preventDefault(); wake(); }
});

// ---------- events ----------
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-tab],[data-star],[data-cat],[data-vod],[data-sort],[data-sortpick],[data-k]"); if (!t) return;
  if (t.dataset.tab) return setTab(t.dataset.tab);
  if (t.dataset.star) { e.stopPropagation(); return toggleFav(t.dataset.star); }
  if (t.dataset.cat) { homeCat = t.dataset.cat; return render(); }
  if (t.dataset.vod) { vodKind = t.dataset.vod; return render(); }
  if (t.dataset.sort) return sortSheet();
  if (t.dataset.sortpick) { setSort(vodKind, t.dataset.sortpick); closeSheet(); render(); const b = $("[data-sort]"); if (b) b.focus({ preventScroll: true }); return; }
  if (t.dataset.k && !t.closest("#sheet")) openItem(t.dataset.k);
});
document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches && e.target.matches("[data-k][role=button]") && $("#player").hidden) openItem(e.target.dataset.k); });
$("#srcPill").onclick = () => (cfg ? sourceMenu() : null);
$("#btnRefresh").innerHTML = svg("refresh"); $("#btnGear").innerHTML = svg("gear");
$("#btnRefresh").onclick = () => { if (cfg) loadSource(true); };
$("#btnGear").onclick = settingsSheet;
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && cfg && D && tab === "guide") render(); }); // redraw on return; no polling
window.addEventListener("pagehide", saveProgress);
initPlayer();
if (storedGateOk()) { rememberGate(LS.get("gateTok", "")); afterGate(); }
else renderGate();
window.__ctw = { get D() { return D; }, get cfg() { return cfg; }, favs, VERSION, submitGate, hashOk, render, sortedView, sortOf, SORTS, applySearch, get searchSeq() { return searchSeq; } };
