#!/usr/bin/env python3
"""Synthetic test data for CHOOB TUBE WEB: ~33k-entry M3U, ~201k-programme XMLTV, an 'xxx' second source,
and tiny real media (HLS, MPEG-TS, MP4) made with ffmpeg. No provider data is used anywhere."""
import os, random, subprocess, time, sys
from datetime import datetime, timezone
OUT = sys.argv[1] if len(sys.argv) > 1 else "test/fixtures-out"
HOST = os.environ.get("FIX_HOST", "http://127.0.0.1:18791")
os.makedirs(OUT + "/media/hls", exist_ok=True)
random.seed(62)
GROUPS = [("USA | Sports", "SPORTS"), ("USA | News", "NEWS"), ("USA | Kids", "KIDS"), ("USA | Entertainment", "ENT"), ("USA | Movies", "CINEMA"), ("USA | Music", "MUSIC"), ("USA | Docs", "DOCU"), ("Local | ABC NBC CBS", "LOCAL"), ("24/7 | Shows", "LOOP")]
TEAMS = ["Lakers", "Celtics", "Bulls", "Knicks", "Heat", "Suns", "Warriors", "Nuggets", "Jazz", "Spurs", "Chiefs", "Broncos", "Raiders", "49ers"]
lines = ["#EXTM3U"]; chans = []
n_live_base = 7000
for i in range(n_live_base):
    g, tag = GROUPS[i % len(GROUPS)]
    name = f"{tag} Channel {i:04d}" if tag != "SPORTS" or i % 5 else f"ESPN+ {i % 99:02d}: {random.choice(TEAMS)} vs {random.choice(TEAMS)}"
    tid = "" if i % 10 == 7 else f"ch{i}.us"   # 10% without tvg-id: guide matched by display name
    url = f"{HOST}/media/hls/index.m3u8" if i % 50 == 0 else f"{HOST}/media/live.ts?c={i}"
    chans.append((tid, name, i))
    lines += [f'#EXTINF:-1 tvg-id="{tid}" tvg-name="{name}" tvg-logo="" group-title="{g}",US: {name} HD', url]
    if i % 3 == 0:  # duplicate feeds that merge into one channel
        lines += [f'#EXTINF:-1 tvg-id="{tid}" tvg-name="{name}" group-title="{g}",US: {name} FHD', url]
WORDS = ["Apex", "Bravo", "Comet", "Delta", "Echo", "Foxtrot", "Gamma", "Helix", "Indigo", "Jupiter", "Kilo", "Lima", "Metro", "Nova", "Omega", "Pixel", "Quartz", "Radar", "Sigma", "Tango", "Ultra", "Vortex", "Willow", "Xenon", "Yonder", "Zephyr"]
MGEN = ["Action", "Comedy", "Drama", "Horror", "Sci-Fi"]
for i in range(15000):   # varied first letters, genres and years (every 13th has no year) so the sort tests are meaningful
    pre = "" if i < 100 else WORDS[(i * 7) % 26] + " "
    yr = "" if i % 13 == 5 else f" ({1980 + i % 45})"
    lines += [f'#EXTINF:-1 tvg-type="movie" tvg-logo="" group-title="Movies | {MGEN[i % 5]}",{pre}Test Movie {i:05d}{yr}', f"{HOST}/media/movie.mp4?m={i}"]
shows = 0
while len(lines) // 2 < 33000:
    for s in range(1, 3):
        for e in range(1, 5):
            spre = "" if shows < 20 else WORDS[(shows * 5) % 26] + " "
            syr = f" ({1990 + shows % 33})" if shows % 4 else ""
            lines += [f'#EXTINF:-1 tvg-type="series" group-title="Series | {["Drama", "Comedy", "Crime"][shows % 3]}",{spre}Test Show {shows:04d}{syr} S{s:02d}E{e:02d}', f"{HOST}/media/movie.mp4?s={shows}&e={s}{e}"]
    shows += 1
open(OUT + "/list.m3u", "w").write("\n".join(lines) + "\n")
x = ["#EXTM3U"] + sum([[f'#EXTINF:-1 tvg-id="adult{i}" group-title="XXX | Adult",XXX Adult {i:03d}', f"{HOST}/media/live.ts?x={i}"] for i in range(200)], [])
open(OUT + "/xxx.m3u", "w").write("\n".join(x) + "\n")
# XMLTV: ~201k programmes over -4 h .. +24 h
now = int(time.time()) // 1800 * 1800
fmt = lambda t: datetime.fromtimestamp(t, timezone.utc).strftime("%Y%m%d%H%M%S +0000")
with open(OUT + "/guide.xml", "w") as f:
    f.write('<?xml version="1.0" encoding="UTF-8"?>\n<tv>\n')
    for tid, name, i in chans:
        cid = tid or f"alt{i}.guide"
        f.write(f'<channel id="{cid}"><display-name>{name.replace("&", "&amp;")}</display-name></channel>\n')
    count = 0
    for tid, name, i in chans:
        cid = tid or f"alt{i}.guide"; t = now - 4 * 3600
        for k in range(29):
            d = random.choice([1800, 3600, 3600, 5400])
            title = f"{random.choice(TEAMS)} vs {random.choice(TEAMS)}" if "ESPN" in name and k == 8 else f"Show {i}-{k} &amp; Friends"
            f.write(f'<programme start="{fmt(t)}" stop="{fmt(t + d)}" channel="{cid}"><title>{title}</title><desc>Episode {k} of a synthetic test programme.</desc><category>Test</category></programme>\n')
            t += d; count += 1
    f.write("</tv>\n")
print("entries", len(lines) // 2, "xxx", 200, "programmes", count, "sizes", {k: os.path.getsize(OUT + "/" + k) for k in ("list.m3u", "guide.xml", "xxx.m3u")})
ff = ["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=25", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "40", "-c:v", "libx264", "-preset", "veryfast", "-g", "50", "-pix_fmt", "yuv420p", "-c:a", "aac"]
if not os.path.exists(OUT + "/media/live.ts"):
    subprocess.run(ff + ["-f", "mpegts", OUT + "/media/live.ts"], check=True)
    subprocess.run(ff + ["-movflags", "+faststart", OUT + "/media/movie.mp4"], check=True)
    subprocess.run(ff + ["-f", "hls", "-hls_time", "2", "-hls_list_size", "0", "-hls_segment_filename", OUT + "/media/hls/seg%03d.ts", OUT + "/media/hls/index.m3u8"], check=True)
print("media ok")
