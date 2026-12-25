#!/usr/bin/env python3
"""Fresh whole-catalog HLS audit. Tests HTTP playlist/segment access and attempts a short FFmpeg decode.
A successful sample means decodable media was obtained at audit time, not proof of a named live programme.
"""
import concurrent.futures, json, re, subprocess, time
from urllib.parse import urljoin
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

CATALOG = "public/tv-catalog.json"
TIMEOUT = 10
MAX_BYTES = 65536
FFMPEG_TIMEOUT = 18
UA = "HI5TZ-TV-Catalog-Audit/1.0"

with open(CATALOG, encoding="utf-8") as f:
    catalog = json.load(f)

channels = []
for category in catalog.get("categories", []):
    for ch in category.get("channels", []):
        url = ch.get("streamUrl", "")
        if url.startswith("https://"):
            channels.append({ "id": ch.get("id"), "name": ch.get("name"),
                "category": ch.get("category", category.get("id")),
                "url": url, "territories": ch.get("territories", ["*"]) })

# Probe each distinct URL once; retain every catalogue entry linked to that URL.
by_url = {}
for ch in channels:
    by_url.setdefault(ch["url"], []).append(ch)
urls = list(by_url)

def fetch(url, limit=MAX_BYTES):
    req = Request(url, headers={"User-Agent": UA, "Range": f"bytes=0-{limit-1}", "Accept": "*/*"})
    with urlopen(req, timeout=TIMEOUT) as r:
        return r.status, r.read(limit), r.geturl()

def probe(url):
    out = {"url": url, "httpStatus": None, "playlist": "not-tested",
           "segment": "not-tested", "decode": "not-tested",
           "sampleResolution": None, "sampleCodecs": None, "status": "inconclusive", "reason": ""}
    try:
        status, body, final_url = fetch(url)
        out["httpStatus"] = status
        txt = body.decode("utf-8", "replace")
        if not 200 <= status < 300 or "#EXTM3U" not in txt[:4096]:
            out.update(status="failed", playlist="invalid", reason="Root response is not a successful HLS playlist")
            return out
        out["playlist"] = "reachable"
        current, current_url = txt, final_url
        media_uri = None
        for _ in range(3):
            if "#EXT-X-STREAM-INF" in current:
                lines = [x.strip() for x in current.splitlines() if x.strip()]
                variant = None
                for i, line in enumerate(lines[:-1]):
                    if line.startswith("#EXT-X-STREAM-INF"):
                        variant = lines[i+1]
                        break
                if not variant:
                    break
                child = urljoin(current_url, variant)
                if not child.startswith("https://"):
                    out.update(status="failed", reason="Non-HTTPS variant URL")
                    return out
                cs, cb, current_url = fetch(child)
                if not 200 <= cs < 300:
                    out.update(status="failed", reason=f"Variant HTTP {cs}")
                    return out
                current = cb.decode("utf-8", "replace")
                if "#EXTM3U" not in current[:4096]:
                    out.update(status="failed", reason="Variant is not an HLS playlist")
                    return out
                continue
            m = re.search(r'#EXT-X-MAP:[^\n]*URI="([^"]+)"', current)
            if m:
                media_uri = m.group(1)
            if not media_uri:
                media_uri = next((x.strip() for x in current.splitlines()
                    if x.strip() and not x.lstrip().startswith("#")), None)
            break
        if not media_uri:
            out.update(status="inconclusive", reason="Playlist reachable; no media URI found")
            return out
        seg_url = urljoin(current_url, media_uri)
        if not seg_url.startswith("https://"):
            out.update(status="failed", reason="Non-HTTPS media object URL")
            return out
        ss, _, _ = fetch(seg_url, 16384)
        if not 200 <= ss < 300:
            out.update(status="failed", segment=f"http-{ss}", reason=f"Media object HTTP {ss}")
            return out
        out["segment"] = "reachable"
        # Decode a short sample; no geo, DRM, or provider controls are bypassed.
        cmd = ["ffmpeg", "-nostdin", "-v", "error", "-i", url, "-t", "2",
               "-map", "0:v:0?", "-map", "0:a:0?", "-f", "null", "-"]
        try:
            p = subprocess.run(cmd, capture_output=True, text=True, timeout=FFMPEG_TIMEOUT)
            if p.returncode == 0:
                meta = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0",
                    "-show_entries", "stream=width,height", "-of", "json", url],
                    capture_output=True, text=True, timeout=FFMPEG_TIMEOUT)
                if meta.returncode == 0:
                    try:
                        streams = json.loads(meta.stdout).get("streams", [])
                        video = next((x for x in streams if x.get("codec_type") == "video"), None)
                        audio = next((x for x in streams if x.get("codec_type") == "audio"), None)
                        if video and video.get("width") and video.get("height"):
                            out["sampleResolution"] = [video.get("width"), video.get("height")]
                        out["sampleCodecs"] = {
                            "video": (video or {}).get("codec_name"),
                            "audio": (audio or {}).get("codec_name"),
                        }
                    except Exception:
                        pass
                out.update(decode="passed", status="working-sample",
                           reason="Playlist and media reachable; FFmpeg decoded a short sample")
            else:
                msg = (p.stderr or "FFmpeg could not decode sample").strip().splitlines()
                out.update(decode="failed", status="failed",
                           reason=("FFmpeg: " + (msg[-1] if msg else "decode error"))[:240])
        except subprocess.TimeoutExpired:
            out.update(decode="timeout", status="inconclusive", reason="Decode attempt timed out")
    except HTTPError as e:
        out.update(httpStatus=e.code, status="failed" if e.code in (400,401,403,404,410,451) else "inconclusive",
                   reason=f"Root HTTP {e.code}; provider/region policy may apply")
    except (TimeoutError, URLError, OSError) as e:
        out.update(status="inconclusive", reason=(str(e) or type(e).__name__)[:220])
    except Exception as e:
        out.update(status="inconclusive", reason=(str(e) or type(e).__name__)[:220])
    return out

started = int(time.time())
with concurrent.futures.ThreadPoolExecutor(max_workers=32) as pool:
    results = list(pool.map(probe, urls))
lookup = {r["url"]: r for r in results}
expanded = []
for ch in channels:
    expanded.append({**ch, **{k:v for k,v in lookup[ch["url"]].items() if k != "url"}})

counts = {s: sum(1 for r in results if r["status"] == s)
          for s in ("working-sample", "failed", "inconclusive")}
report = {
 "generatedAt": int(time.time()), "startedAt": started,
 "catalogEntries": len(channels), "uniqueHttpsUrls": len(urls),
 "duplicateUrlEntries": len(channels)-len(urls),
 "uniqueUrlCounts": counts,
 "catalogEntryCounts": {s: sum(1 for r in expanded if r["status"] == s)
                        for s in ("working-sample", "failed", "inconclusive")},
 "resolutionVerified720pOrHigher": sum(1 for r in results
     if r.get("sampleResolution") and min(r["sampleResolution"]) >= 720),
 "results": expanded,
 "method": "Current HTTPS HLS playlist + one media object reachability, followed by a 2-second FFmpeg decode attempt. Successful sample is not proof of continuous/live programming or playback in HI5TZ Android WebView/Tanzania; geo/provider errors are not bypassed."
}
with open("tv-catalog-audit-results.json", "w", encoding="utf-8") as f:
    json.dump(report, f, ensure_ascii=False, indent=2)
print(json.dumps({k:v for k,v in report.items() if k != "results"}, indent=2))
