#!/usr/bin/env python3
"""Probe public HLS candidates. Network checks only; never certifies rights or in-app playback."""
import concurrent.futures
import json
import re
import time
from urllib.parse import urljoin
from urllib.request import Request, urlopen
from urllib.error import HTTPError

SOURCE = "HI5TZ-TV-Stream-Checker/2.0"
TIMEOUT = 12
MAX_BYTES = 65536

with open("public/tv-candidates.json", encoding="utf-8") as f:
    doc = json.load(f)

items, seen = [], set()
for candidate in doc.get("candidates", []):
    for url in [candidate.get("streamUrl")] + (candidate.get("alternateStreams") or []):
        if url and url.startswith("https://") and url not in seen:
            seen.add(url)
            items.append({
                "id": candidate.get("id"),
                "name": candidate.get("name"),
                "territories": candidate.get("territories", []),
                "url": url,
            })

def fetch(url, limit=MAX_BYTES):
    req = Request(url, headers={
        "User-Agent": SOURCE,
        "Range": "bytes=0-" + str(limit - 1),
        "Accept": "*/*",
    })
    with urlopen(req, timeout=TIMEOUT) as response:
        body = response.read(limit)
        return response.status, response.headers.get("Content-Type", ""), body, response.geturl()

def playlist_uris(text):
    return [line.strip() for line in text.splitlines()
            if line.strip() and not line.lstrip().startswith("#")]

def probe(item):
    result = {**item, "status": "failed", "httpStatus": None,
              "contentType": None, "childPlaylist": "not-tested",
              "sampleSegment": "not-tested", "reason": None,
              "checkedAt": int(time.time())}
    try:
        status, ctype, body, final_url = fetch(item["url"])
        result["httpStatus"], result["contentType"] = status, ctype
        text = body.decode("utf-8", "replace")
        if not 200 <= status < 300 or "#EXTM3U" not in text[:4096]:
            result["reason"] = "Root response was not a successful HLS playlist"
            return result

        current_text, current_url = text, final_url
        # Follow up to two nested playlist levels (master -> variant -> media).
        for depth in range(2):
            uris = playlist_uris(current_text)
            if not uris:
                break
            child = urljoin(current_url, uris[0])
            if not child.startswith("https://"):
                result["reason"] = "Playlist references a non-HTTPS child"
                return result
            try:
                cs, ct, cb, child_final = fetch(child)
                child_text = cb.decode("utf-8", "replace")
                if not 200 <= cs < 300:
                    result["childPlaylist"] = "http-" + str(cs)
                    result["reason"] = "Child playlist request failed"
                    return result
                if "#EXTM3U" in child_text[:4096]:
                    result["childPlaylist"] = "reachable"
                    current_text, current_url = child_text, child_final
                    continue
                # A non-playlist URI at this level is likely a media segment.
                result["sampleSegment"] = "reachable" if 200 <= cs < 300 else "failed"
                result["reason"] = "HLS playlist and referenced media response reachable"
                result["status"] = "playlist-and-segment-reachable"
                return result
            except Exception as exc:
                result["childPlaylist"] = "unreachable"
                result["reason"] = "Child request: " + str(exc)[:160]
                return result

        # For a media playlist, sample the first media URI. EXT-X-MAP is also
        # checked when present, because fragmented MP4 playlists need an init segment.
        media_uri = None
        map_match = re.search(r'#EXT-X-MAP:[^\\n]*URI="([^"]+)"', current_text)
        if map_match:
            media_uri = map_match.group(1)
        if not media_uri:
            uris = playlist_uris(current_text)
            media_uri = uris[0] if uris else None
        if media_uri:
            media_url = urljoin(current_url, media_uri)
            if not media_url.startswith("https://"):
                result["reason"] = "Media playlist references a non-HTTPS segment"
                return result
            ss, _, _, _ = fetch(media_url, 16384)
            result["sampleSegment"] = "reachable" if 200 <= ss < 300 else "http-" + str(ss)
            if not 200 <= ss < 300:
                result["reason"] = "Media segment request failed"
                return result
            result["status"] = "playlist-and-segment-reachable"
            result["reason"] = "HLS playlist and one referenced media object responded"
        else:
            result["reason"] = "Playlist responded but no media URI was found"
    except HTTPError as exc:
        result["httpStatus"] = exc.code
        result["reason"] = "HTTP " + str(exc.code)
    except Exception as exc:
        result["reason"] = str(exc)[:220]
    return result

with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
    results = list(pool.map(probe, items))

report = {
    "generatedAt": int(time.time()),
    "total": len(results),
    "manifestReachable": sum(x["status"] in ("playlist-and-segment-reachable",) for x in results),
    "results": results,
    "warning": "This checks one playlist path and one media object only. It does not decode video, verify playback in HI5TZ WebView/from Tanzania, establish rights, or guarantee continuity."
}
with open("tv-stream-check-results.json", "w", encoding="utf-8") as f:
    json.dump(report, f, ensure_ascii=False, indent=2)
print(json.dumps({k: v for k, v in report.items() if k != "results"}, indent=2))
for x in results:
    print(x["status"], x["name"], x["territories"], x["httpStatus"], x["reason"])
