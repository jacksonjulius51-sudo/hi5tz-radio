#!/usr/bin/env python3
"""Audit Tanzania TV candidate streams for HLS reachability, WebView CORS and HD decoding.

This is a technical screen only. It does not grant broadcast rights or guarantee
continuous service. Candidates with unconfirmed rights remain test-only.
"""
import concurrent.futures
import json
import subprocess
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urljoin, urlparse
import re
import html
from urllib.request import Request, urlopen

ORIGIN = "https://hi5tz-radio-website-production.up.railway.app"
USER_AGENT = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36 HI5TZTVApp/1.0"
TIMEOUT = 12

with open("public/tv-candidates.json", encoding="utf-8") as handle:
    document = json.load(handle)

items, seen = [], set()
official_candidates = []
for candidate in document.get("candidates", []):
    if "TZ" not in (candidate.get("territories") or []):
        continue
    if candidate.get("officialWebsite"):
        official_candidates.append(candidate)
    for url in [candidate.get("streamUrl")] + (candidate.get("alternateStreams") or []):
        if url and url.startswith("https://") and url not in seen:
            seen.add(url)
            items.append({
                "id": candidate.get("id"),
                "name": candidate.get("name"),
                "category": candidate.get("category"),
                "territories": candidate.get("territories", []),
                "rightsStatus": candidate.get("rightsStatus", "unconfirmed"),
                "url": url,
            })

def fetch_official_page(url):
    request = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/xhtml+xml,*/*"})
    with urlopen(request, timeout=TIMEOUT) as response:
        return response.status, response.geturl(), response.read(1_500_000).decode("utf-8", "replace")

def discover_official_sources(candidate):
    root = candidate["officialWebsite"]
    queue = [(root, 0)]
    visited = set()
    found_streams, found_embeds, page_checks = set(), set(), []
    while queue and len(visited) < 8:
        url, depth = queue.pop(0)
        if url in visited:
            continue
        visited.add(url)
        try:
            status, final_url, body = fetch_official_page(url)
            page_checks.append({"url": url, "finalUrl": final_url, "httpStatus": status})
        except Exception as error:
            page_checks.append({"url": url, "error": str(error)[:180]})
            continue
        decoded = html.unescape(body).replace("\\/", "/")
        for match in re.findall(r'https?://[^\\s"\\'<>\\\\]+', decoded, re.I):
            candidate_url = match.rstrip(");,]}\\\'")
            if re.search(r'\\.m3u8(?:[?#]|$)', candidate_url, re.I):
                found_streams.add(candidate_url)
        for raw in re.findall(r'''(?:src|href)\\s*=\\s*["']([^"']+)["']''', decoded, re.I):
            absolute = urljoin(final_url, html.unescape(raw))
            if not absolute.startswith("https://"):
                continue
            parsed = urlparse(absolute)
            if parsed.path.lower().endswith(".m3u8"):
                found_streams.add(absolute)
            elif depth < 2 and (raw.startswith("//") or parsed.netloc == urlparse(final_url).netloc):
                if re.search(r'iframe|embed|player|live|stream', raw, re.I):
                    found_embeds.add(absolute)
                    queue.append((absolute, depth + 1))
        if depth == 0:
            scripts = re.findall(r'''<script[^>]+src=["']([^"']+)["']''', decoded, re.I)
            for raw in scripts[:8]:
                absolute = urljoin(final_url, html.unescape(raw))
                if absolute.startswith("https://") and urlparse(absolute).netloc == urlparse(final_url).netloc:
                    queue.append((absolute, depth + 1))
    return {"officialWebsite": root, "pagesChecked": page_checks,
            "embedPages": sorted(found_embeds), "discoveredHlsUrls": sorted(found_streams)}

official_discoveries = []
for candidate in official_candidates:
    discovery = discover_official_sources(candidate)
    official_discoveries.append({"id": candidate.get("id"), "name": candidate.get("name"), **discovery})
    for url in discovery["discoveredHlsUrls"]:
        if url not in seen:
            seen.add(url)
            items.append({
                "id": candidate.get("id"), "name": candidate.get("name"),
                "category": candidate.get("category"),
                "territories": candidate.get("territories", []),
                "rightsStatus": candidate.get("rightsStatus", "unconfirmed"),
                "url": url, "discoveredFromOfficialWebsite": candidate.get("officialWebsite")
            })

def fetch(url, limit=65536):
    request = Request(url, headers={
        "User-Agent": USER_AGENT,
        "Origin": ORIGIN,
        "Accept": "*/*",
        "Range": "bytes=0-" + str(limit - 1),
    })
    with urlopen(request, timeout=TIMEOUT) as response:
        return response.status, dict(response.headers), response.read(limit), response.geturl()

def playlist_uris(text):
    return [line.strip() for line in text.splitlines()
            if line.strip() and not line.lstrip().startswith("#")]

def check_hls_and_cors(url):
    current = url
    cors_objects = []
    media_url = None
    for depth in range(3):
        status, headers, body, final_url = fetch(current)
        allow = headers.get("Access-Control-Allow-Origin", "")
        cors_ok = allow == "*" or allow == ORIGIN
        cors_objects.append({"url": current, "httpStatus": status,
                             "allowOrigin": allow, "cors": cors_ok})
        if not 200 <= status < 300:
            raise RuntimeError("HTTP " + str(status))
        text = body.decode("utf-8", "replace")
        if "#EXTM3U" not in text[:4096]:
            if depth == 0:
                raise RuntimeError("Root response is not an HLS playlist")
            media_url = final_url
            break
        map_uri = None
        marker = '#EXT-X-MAP:'
        for line in text.splitlines():
            if line.startswith(marker) and 'URI="' in line:
                map_uri = line.split('URI="', 1)[1].split('"', 1)[0]
                break
        uris = playlist_uris(text)
        next_uri = map_uri or (uris[0] if uris else None)
        if not next_uri:
            raise RuntimeError("HLS playlist has no media object")
        next_url = urljoin(final_url, next_uri)
        if not next_url.startswith("https://"):
            raise RuntimeError("Playlist references non-HTTPS media")
        # A child playlist is followed; a media segment is checked on next fetch.
        current = next_url
    if media_url is None:
        status, headers, body, final_url = fetch(current, 16384)
        allow = headers.get("Access-Control-Allow-Origin", "")
        cors_ok = allow == "*" or allow == ORIGIN
        cors_objects.append({"url": current, "httpStatus": status,
                             "allowOrigin": allow, "cors": cors_ok})
        if not 200 <= status < 300:
            raise RuntimeError("Media object HTTP " + str(status))
        media_url = final_url
    return {"mediaUrl": media_url, "corsObjects": cors_objects,
            "corsPass": all(x["cors"] for x in cors_objects)}

def decode_hd(url):
    probe = subprocess.run([
        "ffprobe", "-v", "error", "-rw_timeout", "12000000",
        "-user_agent", USER_AGENT, "-show_entries",
        "stream=codec_type,width,height", "-of", "json", url
    ], capture_output=True, text=True, timeout=35)
    if probe.returncode != 0:
        return {"decodePass": False, "resolution": None,
                "reason": (probe.stderr or "ffprobe failed")[-300:]}
    data = json.loads(probe.stdout or "{}")
    videos = [x for x in data.get("streams", []) if x.get("codec_type") == "video"]
    if not videos:
        return {"decodePass": False, "resolution": None, "reason": "No video stream"}
    width = max(int(x.get("width") or 0) for x in videos)
    height = max(int(x.get("height") or 0) for x in videos)
    sample = subprocess.run([
        "ffmpeg", "-nostdin", "-v", "error", "-rw_timeout", "12000000",
        "-user_agent", USER_AGENT, "-i", url, "-t", "8", "-map", "0:v:0",
        "-f", "null", "-"
    ], capture_output=True, text=True, timeout=45)
    return {"decodePass": sample.returncode == 0 and width >= 1280 and height >= 720,
            "resolution": str(width) + "x" + str(height),
            "reason": (sample.stderr or "")[-300:] if sample.returncode else "8-second FFmpeg sample decoded"}

def audit(item):
    result = {**item, "checkedAt": int(time.time()), "hlsPass": False,
              "corsPass": False, "decodePass": False, "resolution": None,
              "status": "failed", "reason": ""}
    try:
        hls = check_hls_and_cors(item["url"])
        result["hlsPass"] = True
        result["corsObjects"] = hls["corsObjects"]
        result["corsPass"] = hls["corsPass"]
        decoded = decode_hd(item["url"])
        result.update(decoded)
        if result["hlsPass"] and result["corsPass"] and result["decodePass"]:
            result["status"] = "technical-pass-rights-review-needed"
            if item["rightsStatus"] in ("licensed", "confirmed", "authorized"):
                result["status"] = "technical-pass-rights-confirmed"
        else:
            result["status"] = "technical-check-failed"
            result["reason"] = decoded.get("reason", "HLS or CORS checks failed")
    except HTTPError as error:
        result["reason"] = "HTTP " + str(error.code)
    except (URLError, TimeoutError, OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
        result["reason"] = str(error)[:300]
    except Exception as error:
        result["reason"] = str(error)[:300]
    return result

started = time.time()
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    results = list(pool.map(audit, items))
counts = {}
for item in results:
    counts[item["status"]] = counts.get(item["status"], 0) + 1
report = {
    "generatedAt": int(time.time()),
    "origin": ORIGIN,
    "totalUniqueTanzaniaUrls": len(results),
    "counts": counts,
    "results": results,
    "durationSeconds": round(time.time() - started, 1),
    "warning": "Technical checks do not establish broadcast rights or guarantee continuous availability. Only rights-confirmed feeds may be promoted to the live catalogue."
}
with open("tanzania-tv-audit-results.json", "w", encoding="utf-8") as handle:
    json.dump(report, handle, ensure_ascii=False, indent=2)
print(json.dumps({key: value for key, value in report.items() if key != "results"}, indent=2))
for item in results:
    print(item["status"], item["name"], item["resolution"], item["reason"])
