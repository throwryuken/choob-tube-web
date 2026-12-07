// CHOOB TUBE WEB parse worker: M3U + XMLTV parsing off the main thread. Never logs URLs or file contents.
"use strict";
const keyDrop = /\b(fhd|uhd|4k|hd|sd|hevc|backup|feed|channel|tv|the)\b/g;
const fold = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " ").replace(/\+/g, " plus ");
const key = (clean) => fold(clean).replace(keyDrop, " ").replace(/[^a-z0-9]+/g, "");
const unesc = (s) => s.indexOf("&") < 0 ? s : s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
const RX = {
  stamp: /\s*\(\d{4} \d{2} \d{2} \d{1,2}:\d{2}(?::\d{2})?\)\s*$/, brackets: /\[[^\]]*\]/g,
  parenLead: /^\((?:US|USA|UK|CA|MX|MEX|AU|[A-Z]{2,4})\)\s*/, cLead: /^(?:USA|US|UK|CA|MEX|MX|AU|LATAM|[A-Z]{2})\s*[:|]\s*/, cLead2: /^(?:USA|US|UKHD|UKSD|UK|CA|MEX|MX)\s+(?=\S)/,
  qLead: /^(?:HEVC\s+)?(?:FHD|UHD|4K|HD|SD)\s+(?=\S)/i, feed: /\s*\((?:H|D|A|S|E|X|X2|STV|PC|HD|FHD|SD|UHD|4K|HEVC|Backup|BACKUP|VIP)\)/g,
  qTail: /(?:\s+(?:FHD|UHD|4K|HD|SD|HEVC|H265|H\.265|1080p|720p|2160p|VIP|Backup|BACKUP))+\s*$/i, rel: /\s+(?:\d{3,4}p\s+)?(?:WEBRip|WEB-DL|BluRay|HDTV|WEB)[-\w.]*\s*$/i,
};
function clean(raw) {
  let s = unesc(raw.trim()).replace(RX.stamp, "").replace(RX.brackets, " ").replace(/`/g, "'");
  for (let i = 0; i < 3; i++) { s = s.trim().replace(RX.parenLead, "").replace(RX.cLead, "").replace(RX.cLead2, "").replace(RX.qLead, "").replace(/^[:|\- ]+/, ""); }
  s = s.replace(RX.feed, "").replace(RX.rel, "").replace(RX.qTail, "").replace(/\s{2,}/g, " ").trim().replace(/[:|\- ]+$/, "").replace(/\s+:\s+/g, ": ");
  return s || raw.trim();
}
const CATS = [["sports", /sport|espn|nfl|nba|mlb|nhl|ncaa|ufc|wwe|boxing|soccer|football|futbol|golf|tennis|racing|f1|nascar|cricket|rugby|dazn|bein|ppv|league|tsn|sky sports/i],
  ["news", /news|cnn|fox news|msnbc|cnbc|bloomberg|weather/i], ["kids", /kids|cartoon|disney|nick|junior|baby|boomerang/i],
  ["music", /music|mtv|vh1|radio/i], ["docs", /docu|discovery|history|nat ?geo|science|animal/i], ["movies", /movie|cinema|hbo|showtime|starz|cinemax|film|max\b/i],
  ["247", /24\/7/i], ["local", /local|abc|nbc|cbs|fox|pbs|cw\b/i], ["intl", /latino|spanish|arab|india|french|german|italia|portugal|brasil|uk\b|canada/i]];
const category = (g, n) => { for (const [c, rx] of CATS) if (rx.test(g)) return c; for (const [c, rx] of CATS) if (rx.test(n)) return c; return "ent"; };
const matchup = /\s(?:vs\.?|v\.?|@|at|x)\s/i;
const epRx = /^(.*?)[\s._-]+S(\d{1,2})\s*E(\d{1,3})\b/i;
const yearRx = /[\s(]((?:19|20)\d{2})\)?\s*$/;

async function* lines(url, headers) {
  const r = await fetch(url, { headers: headers || {} });
  if (!r.ok) throw new Error("HTTP " + r.status);
  const total = Number(r.headers.get("content-length") || 0);
  const rd = r.body.getReader(); const dec = new TextDecoder(); let buf = "", got = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    got += value.length; buf += dec.decode(value, { stream: true });
    const cut = buf.lastIndexOf("\n");
    if (cut >= 0) { yield [buf.slice(0, cut), got, total]; buf = buf.slice(cut + 1); }
  }
  buf += dec.decode(); if (buf) yield [buf, got, total];
}

async function parseM3u(url, headers) {
  const live = new Map(), movies = [], shows = new Map();
  let pending = null, n = 0, lastPost = 0;
  const attrRx = /([a-zA-Z0-9-]+)="([^"]*)"/g;
  for await (const [chunk, got, total] of lines(url, headers)) {
    for (const raw of chunk.split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith("#EXTINF")) { pending = line; continue; }
      if (line[0] === "#" || !pending) continue;
      const info = pending; pending = null; n++;
      let inQ = false, comma = -1;
      for (let i = 0; i < info.length; i++) { const c = info[i]; if (c === '"') inQ = !inQ; else if (c === "," && !inQ) { comma = i; break; } }
      const head = comma >= 0 ? info.slice(0, comma) : info; let name = comma >= 0 ? info.slice(comma + 1).trim() : "";
      let id = "", tn = "", logo = "", group = "", type = "", rate = 0; let m; attrRx.lastIndex = 0;
      while ((m = attrRx.exec(head))) { const k = m[1].toLowerCase(), v = m[2]; if (k === "tvg-id") id = v; else if (k === "tvg-name") tn = v; else if (k === "tvg-logo") logo = v; else if (k === "group-title") group = unesc(v); else if (k === "tvg-type") type = v.toLowerCase(); else if (k === "rating" || k === "tvg-rating" || k === "vote_average") rate = Math.max(0, Math.min(10, parseFloat(v) || 0)); }
      name = unesc(name || tn); const u = line;
      if (!type) type = /\/movie\//i.test(u) ? "movie" : /\/series\//i.test(u) ? "series" : "live";
      const l = logo.startsWith("https:") ? logo : "";
      if (type === "movie") {
        const c = clean(name); const ym = c.match(yearRx); const y = ym ? +ym[1] : 0; const t = ym ? c.slice(0, ym.index).trim() : c;
        const mv = { k: "m:" + key(t) + ":" + y, n: t, y, g: group, l, u }; if (rate) mv.r = rate; movies.push(mv);
      } else if (type === "series") {
        const c = clean(name); const em = c.match(epRx);
        const sn = em ? em[1].replace(/[._]/g, " ").trim() : c; const sk = "s:" + key(sn);
        let s = shows.get(sk); if (!s) shows.set(sk, s = { k: sk, n: sn, g: group, l, eps: [] }); if (rate && !s.r) s.r = rate;
        s.eps.push({ k: sk + ":" + (em ? +em[2] : 0) + ":" + (em ? +em[3] : s.eps.length + 1), n: c, s: em ? +em[2] : 0, e: em ? +em[3] : s.eps.length + 1, u });
      } else {
        const c = clean(name); const k = "l:" + key(c);
        let ch = live.get(k);
        if (!ch) live.set(k, ch = { k, n: c, g: group, l, id, cat: category(group, c), ev: matchup.test(" " + c + " "), src: [] });
        if (!ch.id && id) ch.id = id; if (!ch.l && l) ch.l = l;
        ch.src.push(u);
      }
    }
    const now = Date.now(); if (now - lastPost > 250) { lastPost = now; postMessage({ type: "progress", n, got, total }); }
  }
  for (const s of shows.values()) s.eps.sort((a, b) => a.s - b.s || a.e - b.e);
  const liveArr = [...live.values()];
  liveArr.forEach((c, i) => (c.no = i + 1));
  const showArr = [...shows.values()];
  return { live: liveArr, movies, shows: showArr, entries: n, ord: buildOrders(movies, showArr) };
}


// ---------- sort index (v1): permutations of the WHOLE catalog, built here so the page never sorts 15k items on its main thread ----------
const ORD_V = 1;
const coll = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const tkey = (n) => String(n || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/^[^A-Za-z0-9]+/, "");
const yearOfName = (n) => { const m = String(n || "").match(yearRx); return m ? +m[1] : 0; };
const genreKey = (g) => String(g || "").replace(/^(?:movies?|films?|vod|series|shows?|tv)\s*[|:>\/-]+\s*/i, "").trim();
function orderOf(items, kind) {
  const n = items.length, idx = new Int32Array(n); for (let i = 0; i < n; i++) idx[i] = i;
  const tk = items.map((o) => tkey(o.n)), yr = items.map((o) => (o.y != null ? o.y : yearOfName(o.n))), gk = items.map((o) => genreKey(o.g)), rt = items.map((o) => o.r || 0);
  const byTitle = (a, b) => coll.compare(tk[a], tk[b]) || a - b;
  const out = {};
  const mk = (cmp) => Int32Array.from(idx).sort(cmp);
  out.title = mk(byTitle);
  out.yearNew = mk((a, b) => (!yr[a] - !yr[b]) || yr[b] - yr[a] || byTitle(a, b));      // unknown year always last
  out.yearOld = mk((a, b) => (!yr[a] - !yr[b]) || yr[a] - yr[b] || byTitle(a, b));
  out.genre = mk((a, b) => (!gk[a] - !gk[b]) || coll.compare(gk[a], gk[b]) || byTitle(a, b)); // no category last
  if (rt.some((x) => x > 0)) out.rating = mk((a, b) => (!rt[a] - !rt[b]) || rt[b] - rt[a] || byTitle(a, b));
  return out;
}
function buildOrders(movies, shows) { return { v: ORD_V, m: orderOf(movies), s: orderOf(shows) }; }

const yearTok = /^(?:19|20)\d{2}$/;
const yearOfItem = (o) => (o.y != null ? o.y : +((String(o.n || "").match(yearRx) || [])[1] || 0));
const normQ = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]+/g, " ");
let SEARCH = null;
function loadSearch(d) {
  SEARCH = {
    live: d.live || [],
    movies: d.movies || [],
    shows: d.shows || [],
  };
  return { ok: true, n: SEARCH.live.length + SEARCH.movies.length + SEARCH.shows.length };
}
function searchCatalog(q, seq) {
  const raw = String(q || "");
  const toks = normQ(raw).split(" ").filter(Boolean);
  if (!toks.length || !SEARCH) return { seq, q: raw, items: [], movieYears: 0, n: 0 };
  const yearN = toks.filter((t) => yearTok.test(t)).map(Number).find((y) => y >= 1900 && y <= 2099) || 0;
  const rest = toks.filter((t) => !(yearN && t === String(yearN)));
  const bareYear = yearN && rest.length === 0;
  const yearHits = [];
  if (yearN) {
    for (const m of SEARCH.movies) if (yearOfItem(m) === yearN) yearHits.push(m);
    yearHits.sort((a, b) => coll.compare(tkey(a.n), tkey(b.n)) || a.k.localeCompare(b.k));
  }
  const seen = new Set(yearHits.map((o) => o.k));
  const text = [];
  const test = (o, kind) => {
    if (seen.has(o.k)) return;
    const n = " " + normQ(o.n);
    let sc = 0;
    for (const t of toks) { const i = n.indexOf(t); if (i < 0) return; sc += n.indexOf(" " + t) >= 0 ? 2 : 1; }
    sc += (n.startsWith(" " + toks[0]) ? 3 : 0) + (kind === "l" ? 1 : 0);
    text.push([sc, o.k, kind, o.n.length]);
  };
  for (const c of SEARCH.live) test(c, "l");
  for (const m of SEARCH.movies) test(m, "m");
  for (const s of SEARCH.shows) test(s, "s");
  text.sort((a, b) => b[0] - a[0] || a[3] - b[3]);
  const items = yearHits.map((o) => ({ k: o.k, kind: "m", year: true })).concat(text.map((x) => ({ k: x[1], kind: x[2] })));
  const cap = bareYear ? yearHits.length + Math.min(2000, text.length) : Math.min(2000, items.length);
  return { seq, q: raw, items: items.slice(0, cap), movieYears: yearHits.length, n: Math.min(cap, items.length) };
}


const xt = (s) => { // XMLTV "20261207120000 +0000"
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4})?/.exec(s || ""); if (!m) return 0;
  let t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  if (m[7]) { const sg = m[7][0] === "-" ? -1 : 1; t -= sg * ((+m[7].slice(1, 3)) * 60 + (+m[7].slice(3))) * 60000; }
  return t;
};
async function parseEpg(url, headers, wantedIds, nameToKey) {
  // wantedIds: lowercased tvg-ids from the playlist. nameToKey: folded channel name -> lowercased id (name fallback, the v0.5.0 "No guide info" fix).
  const want = new Set(wantedIds), alias = new Map(), byId = {};
  const lo = Date.now() - 3 * 3600e3, hi = Date.now() + 36 * 3600e3;
  let buf = "", programmes = 0, kept = 0, lastPost = 0;
  const chRx = /<channel\b[^>]*\bid="([^"]*)"[^>]*>([\s\S]*?)<\/channel>/g, dnRx = /<display-name[^>]*>([^<]*)<\/display-name>/g;
  const prRx = /<programme\b([^>]*)>([\s\S]*?)<\/programme>/g;
  const at = (a, k) => { const m = new RegExp("\\b" + k + '="([^"]*)"').exec(a); return m ? m[1] : ""; };
  const tag = (b, k) => { const m = new RegExp("<" + k + "\\b[^>]*>([\\s\\S]*?)</" + k + ">").exec(b); return m ? unesc(m[1].trim()) : ""; };
  const dec = new TextDecoder();
  const r = await fetch(url, { headers: headers || {} }); if (!r.ok) throw new Error("HTTP " + r.status);
  const total = Number(r.headers.get("content-length") || 0); const rd = r.body.getReader(); let got = 0;
  const work = (text) => {
    let m; chRx.lastIndex = 0;
    while ((m = chRx.exec(text))) {
      const id = m[1].toLowerCase(); if (want.has(id)) continue;
      let d; dnRx.lastIndex = 0;
      while ((d = dnRx.exec(m[2]))) { const t = nameToKey[key(clean(unesc(d[1])))]; if (t) { alias.set(id, t); break; } }
    }
    prRx.lastIndex = 0;
    while ((m = prRx.exec(text))) {
      programmes++;
      let id = at(m[1], "channel").toLowerCase();
      if (!want.has(id)) { id = alias.get(id); if (!id) continue; }
      const st = xt(at(m[1], "start")), sp = xt(at(m[1], "stop"));
      if (sp < lo || st > hi) continue;
      (byId[id] || (byId[id] = [])).push([st, sp, tag(m[2], "title"), tag(m[2], "desc").slice(0, 300), tag(m[2], "category")]);
      kept++;
    }
  };
  for (;;) {
    const { done, value } = await rd.read();
    if (value) { got += value.length; buf += dec.decode(value, { stream: true }); }
    if (done) buf += dec.decode();
    const cut = done ? buf.length : Math.max(buf.lastIndexOf("</programme>") + 12, buf.lastIndexOf("</channel>") + 10);
    if (cut > 11) { work(buf.slice(0, cut)); buf = buf.slice(cut); }
    const now = Date.now(); if (now - lastPost > 250) { lastPost = now; postMessage({ type: "progress", n: programmes, got, total }); }
    if (done) break;
  }
  for (const id in byId) byId[id].sort((a, b) => a[0] - b[0]);
  return { byId, programmes, kept, channels: Object.keys(byId).length };
}

onmessage = async (e) => {
  const { id, cmd } = e.data;
  try {
    let result;
    if (cmd === "m3u") { result = await parseM3u(e.data.url, e.data.headers); if (result) loadSearch(result); }
    else if (cmd === "index") result = buildOrders(e.data.movies || [], e.data.shows || []);
    else if (cmd === "loadSearch") result = loadSearch(e.data);
    else if (cmd === "search") { postMessage({ type: "search", ...(searchCatalog(e.data.q, e.data.seq)) }); return; }
    else if (cmd === "epg") result = await parseEpg(e.data.url, e.data.headers, e.data.wanted, e.data.names);
    else if (cmd === "key") result = e.data.names.map((s) => key(clean(s)));
    postMessage({ type: "done", id, result });
  } catch (err) { postMessage({ type: "error", id, message: String(err && err.message || err).replace(/https?:\/\/\S+/g, "[url]") }); }
};
