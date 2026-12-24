#!/usr/bin/env python3
"""Publish the HD-qualified subset of the HI5TZ TV full-catalog audit."""
import io, json, os, re, sys, zipfile
from pathlib import Path
import requests

OWNER_REPO = "jacksonjulius51-sudo/hi5tz-radio"
RUN_ID = "51559712033"
ARTIFACT_ID = "17759475873"
CORS_RUN_ID = "51579333516"
CORS_ARTIFACT_ID = "17766190227"
API = "https://api.github.com"
TOKEN = os.environ["GITHUB_TOKEN"]
HEADERS = {"Authorization": f"Bearer {TOKEN}", "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}

def get(url):
    r = requests.get(url, headers=HEADERS, timeout=90)
    r.raise_for_status()
    return r

artifact = get(f"{API}/repos/{OWNER_REPO}/actions/artifacts/{ARTIFACT_ID}/zip").content
with zipfile.ZipFile(io.BytesIO(artifact)) as z:
    names = [n for n in z.namelist() if n.endswith(".json")]
    if not names:
        raise SystemExit("Audit artifact contains no JSON results")
    audit = json.loads(z.read(names[0]))

# Load the Android WebView CORS report and keep only feeds whose HLS
# playlist path and first media object allow the HI5TZ app origin.
cors_blob = get(f"{API}/repos/{OWNER_REPO}/actions/artifacts/{CORS_ARTIFACT_ID}/zip").content
with zipfile.ZipFile(io.BytesIO(cors_blob)) as z:
    names = [n for n in z.namelist() if n.endswith(".json")]
    if not names:
        raise SystemExit("WebView CORS artifact contains no JSON results")
    cors_report = json.loads(z.read(names[0]))
cors_ok_urls = {
    str(item.get("url") or "").strip()
    for item in cors_report.get("results", [])
    if item.get("status") == "cors-ok" and item.get("url")
}
if len(cors_ok_urls) < 300:
    raise SystemExit(f"Only {len(cors_ok_urls)} feeds passed Android WebView CORS; refusing to publish fewer than 300.")

# Deduplicate by exact URL, keeping the first audit observation.
unique = {}
for item in audit.get("results", []):
    url = str(item.get("url") or "").strip()
    if url and url not in unique:
        unique[url] = item

selected = []
for url, item in unique.items():
    resolution = item.get("sampleResolution") or []
    if (url not in cors_ok_urls or item.get("status") != "working-sample" or
        len(resolution) < 2 or
        int(resolution[0] or 0) < 1280 or int(resolution[1] or 0) < 720 or
        not url.startswith("https://") or
        re.search(r"geo.?blocked|region.?restricted", str(item.get("name", "")), re.I)):
        continue
    territories = item.get("territories") or ["*"]
    # Keep only feeds whose directory metadata does not exclude Tanzania.
    if "*" not in territories and "TZ" not in territories:
        continue
    selected.append(item)

if len(selected) < 300:
    raise SystemExit(f"Safety/count check failed: expected at least 300 HD + WebView-CORS feeds, got {len(selected)}")

labels = {
    "sports":"Sports & Football","movies":"Movies","music":"Music","african":"African & Swahili",
    "entertainment":"Entertainment","news":"News","kids":"Kids & Family","documentary":"Documentaries",
    "animation":"Animation","auto":"Auto","business":"Business","classic":"Classic TV","comedy":"Comedy",
    "cooking":"Cooking","culture":"Culture","education":"Education","family":"Family","general":"General",
    "legislative":"Public Affairs","lifestyle":"Lifestyle","outdoor":"Outdoor","public":"Public TV",
    "relax":"Relaxation","religious":"Religious","science":"Science","series":"Series","shop":"Shopping",
    "travel":"Travel","weather":"Weather","undefined":"Other Channels"
}
grouped = {}
for item in selected:
    category = str(item.get("category") or "undefined").lower()
    grouped.setdefault(category, []).append({
        "id": str(item.get("id") or re.sub(r"[^a-z0-9]+", "-", str(item.get("name") or "channel").lower()).strip("-")),
        "name": str(item.get("name") or "Channel"),
        "category": category,
        "streamUrl": item["url"],
        "territories": item.get("territories") or ["*"],
        "source": "HI5TZ TV 6,920-unique-URL audit (GitHub Actions run 51559712033)",
        "listingType": "public-directory",
        "technicalStatus": "manifest-reachable",
        "languages": [],
        "sampleResolution": f'{int(item["sampleResolution"][0])}x{int(item["sampleResolution"][1])}',
        "webviewCorsStatus": "pass",
        "webviewCorsRunId": CORS_RUN_ID,
        "webviewCorsArtifactId": CORS_ARTIFACT_ID,
        "note": "A short FFmpeg sample decoded at 720p or higher and the HLS playlist path plus first media object passed Android WebView CORS checks. This still does not confirm continuous live programming, actual in-app video decoding, Tanzania/regional access, or broadcast licensing."
    })

order = ["sports","movies","music","african","entertainment","news","kids","documentary","animation","auto","business","classic","comedy","cooking","culture","education","family","general","legislative","lifestyle","outdoor","public","relax","religious","science","series","shop","travel","weather","undefined"]
catalog = {
    "version": 2,
    "updatedAt": "2026-12-24",
    "policy": {
        "rightsRequired": "licensed",
        "playbackTerritories": ["*"],
        "targetChannels": 300,
        "defaultTerritory": "TZ",
        "listingMode": "public-third-party-directory-webview-cors-screened",
        "sourceScope": "Worldwide public directory feeds screened for HD FFmpeg sample decoding and Android WebView CORS on one HLS path and first media object; geo-blocked-labelled feeds excluded.",
        "publishRule": "Only feeds that passed a short FFmpeg decode sample at 720p or higher and an Android WebView CORS check of the HLS playlist path plus first media object are published. These checks still do not prove continuous live programming, actual in-app video decoding, availability in Tanzania or other African regions, or licensing. App playback errors must be treated as unavailable; do not bypass geo/provider restrictions.",
        "rightsNotice": "Public directory listing is not proof of broadcast rights. Only streams with appropriate authorization should be distributed; remove feeds on rights complaints."
    },
    "audit": {
        "runId": RUN_ID,
        "artifactId": ARTIFACT_ID,
        "uniqueUrlsAudited": len(unique),
        "hdSamplePassedBeforeGeoExclusion": 3277,
        "geoBlockedLabelledExcluded": 80,
        "publishedUniqueFeeds": len(selected),
        "webviewCorsRunId": CORS_RUN_ID,
        "webviewCorsArtifactId": CORS_ARTIFACT_ID,
        "webviewCorsPassed": len(cors_ok_urls),
        "webviewCorsCounts": cors_report.get("counts", {})
    },
    "categories": [{"id": k, "label": labels.get(k, k.title()), "channels": grouped[k]} for k in order if grouped.get(k)]
}
Path("public").mkdir(exist_ok=True)
Path("public/tv-catalog.json").write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(f"Prepared {len(selected)} unique HD sample-qualified feeds across {len(catalog['categories'])} categories.")
