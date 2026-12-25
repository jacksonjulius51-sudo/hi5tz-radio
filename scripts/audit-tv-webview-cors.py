#!/usr/bin/env python3
"""Check HLS playlist and first media-object CORS for the HI5TZ Android WebView."""
import concurrent.futures
import json
import re
import time
from urllib.parse import urljoin
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

ORIGIN = "https://hi5tz-radio-website-production.up.railway.app"
USER_AGENT = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36 HI5TZTVApp/1.0"
TIMEOUT = 10
MAX_BYTES = 131072
CATALOG = "public/tv-catalog.json"

with open(CATALOG, encoding="utf-8") as f:
    catalog = json.load(f)
channels = []
seen = set()
for category in catalog.get("categories", []):
    for channel in category.get("channels", []):
        url = str(channel.get("streamUrl") or "").strip()
        if url.startswith("https://") and url not in seen:
            seen.add(url)
            channels.append({"id": channel.get("id"), "name": channel.get("name"),
                             "category": channel.get("category") or category.get("id"),
                             "url": url})

def fetch(url):
    req = Request(url, headers={
        "User-Agent": USER_AGENT, "Origin": ORIGIN,
        "Accept": "*/*", "Range": "bytes=0-" + str(MAX_BYTES - 1),
    })
    with urlopen(req, timeout=TIMEOUT) as response:
        body = response.read(MAX_BYTES)
        allow = response.headers.get("Access-Control-Allow-Origin")
        cors = allow == "*" or allow == ORIGIN
        return response.status, allow, cors, body, response.geturl(), response.headers.get("Content-Type", "")

def uris(text):
    return [line.strip() for line in text.splitlines()
            if line.strip() and not line.lstrip().startswith("#")]

def probe(channel):
    out = {**channel, "status": "network-failed", "corsStages": [],
           "testedObjects": 0, "reason": ""}
    current_url = channel["url"]
    try:
        for stage in range(3):
            status, allow, cors, body, final_url, ctype = fetch(current_url)
            out["testedObjects"] += 1
            out["corsStages"].append({"stage": "playlist" if stage < 2 else "media",
                                      "httpStatus": status, "allowOrigin": allow,
                                      "cors": cors, "contentType": ctype})
            if not 200 <= status < 300:
                out["status"] = "http-failed"
                out["reason"] = "HTTP " + str(status)
                return out
            if not cors:
                out["status"] = "cors-failed"
                out["reason"] = "Missing or incompatible Access-Control-Allow-Origin"
                return out
            text = body.decode("utf-8", "replace")
            # A successful non-playlist response after a playlist is the media object.
            # Do not parse binary TS/fMP4 bytes as a relative URL.
            if stage > 0 and "#EXTM3U" not in text[:4096]:
                out["status"] = "cors-ok"
                out["reason"] = "Playlist and first media object passed CORS"
                return out
            if stage == 0 and "#EXTM3U" not in text[:4096]:
                out["status"] = "not-hls"
                out["reason"] = "Root response is not an HLS playlist"
                return out
            map_match = re.search(r'#EXT-X-MAP:[^\\n]*URI="([^"]+)"', text)
            next_uri = map_match.group(1) if map_match else (uris(text)[0] if uris(text) else None)
            if not next_uri:
                out["status"] = "cors-ok"
                out["reason"] = "Playlist and all available first-level objects passed CORS"
                return out
            next_url = urljoin(final_url, next_uri)
            if not next_url.startswith("https://"):
                out["status"] = "non-https-child"
                out["reason"] = "Referenced object is not HTTPS"
                return out
            if stage == 2 or "#EXTM3U" not in text[:4096] and stage == 1:
                current_url = next_url
                # Last fetch is the first media segment or init map.
                status, allow, cors, body, final_url, ctype = fetch(current_url)
                out["testedObjects"] += 1
                out["corsStages"].append({"stage": "media", "httpStatus": status,
                                          "allowOrigin": allow, "cors": cors,
                                          "contentType": ctype})
                out["status"] = "cors-ok" if 200 <= status < 300 and cors else ("cors-failed" if 200 <= status < 300 else "http-failed")
                out["reason"] = "Playlist and first media object passed CORS" if out["status"] == "cors-ok" else "First media object failed HTTP/CORS"
                return out
            current_url = next_url
        out["status"] = "cors-ok"
        out["reason"] = "Playlist path passed CORS"
    except HTTPError as exc:
        out["status"] = "http-failed"
        out["reason"] = "HTTP " + str(exc.code)
    except (URLError, TimeoutError, OSError, ValueError) as exc:
        out["status"] = "network-failed"
        out["reason"] = str(exc)[:180]
    except Exception as exc:
        out["status"] = "probe-error"
        out["reason"] = str(exc)[:180]
    return out

started = time.time()
with concurrent.futures.ThreadPoolExecutor(max_workers=32) as pool:
    results = list(pool.map(probe, channels))
counts = {}
for item in results:
    counts[item["status"]] = counts.get(item["status"], 0) + 1
report = {
    "generatedAt": int(time.time()), "origin": ORIGIN,
    "totalUniqueUrls": len(results), "counts": counts, "results": results,
    "warning": "CORS checks cover one HLS path and its first media object only. They do not prove continuous playback, decoding, regional availability, or rights."
}
with open("tv-webview-cors-results.json", "w", encoding="utf-8") as f:
    json.dump(report, f, ensure_ascii=False, indent=2)
print(json.dumps({"totalUniqueUrls": len(results), "counts": counts,
                  "durationSeconds": round(time.time() - started, 1)}, indent=2))
