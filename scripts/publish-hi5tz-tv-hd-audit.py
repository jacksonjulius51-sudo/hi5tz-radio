#!/usr/bin/env python3
"""Publish the HD-qualified subset of the HI5TZ TV full-catalog audit."""
import io, json, os, re, sys, zipfile
from pathlib import Path
import requests

OWNER_REPO = "jacksonjulius51-sudo/hi5tz-radio"
RUN_ID = "51559712033"
ARTIFACT_ID = "17759475873"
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

# Deduplicate by exact URL, keeping the first audit observation.
unique = {}
for item in audit.get("results", []):
    url = str(item.get("url") or "").strip()
    if url and url not in unique:
        unique[url] = item

selected = []
for url, item in unique.items():
    resolution = item.get("sampleResolution") or []
    if (item.get("status") != "working-sample" or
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

if len(selected) != 3197:
    raise SystemExit(f"Safety/count check failed: expected 3197 non-geo-blocked unique 720p+ samples, got {len(selected)}")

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
        "note": "A short FFmpeg sample decoded at 720p or higher during the audit. This is a test-qualified directory feed, not confirmation of continuous live programming, in-app playback, Tanzania/regional access, or broadcast licensing."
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
        "listingMode": "public-third-party-directory",
        "sourceScope": "Worldwide public directory feeds, with geo-blocked-labelled feeds excluded from this HD sample import.",
        "publishRule": "These 3,197 unique HTTPS feeds passed a short FFmpeg decode sample at 720p or higher. The audit does not verify continuous live programming, in-app playback, actual access from Tanzania or other African regions, or licensing. App playback errors must be treated as unavailable; do not bypass geo/provider restrictions.",
        "rightsNotice": "Public directory listing is not proof of broadcast rights. Only streams with appropriate authorization should be distributed; remove feeds on rights complaints."
    },
    "audit": {
        "runId": RUN_ID,
        "artifactId": ARTIFACT_ID,
        "uniqueUrlsAudited": len(unique),
        "hdSamplePassedBeforeGeoExclusion": 3277,
        "geoBlockedLabelledExcluded": 80,
        "publishedUniqueFeeds": len(selected)
    },
    "categories": [{"id": k, "label": labels.get(k, k.title()), "channels": grouped[k]} for k in order if grouped.get(k)]
}
Path("public").mkdir(exist_ok=True)
Path("public/tv-catalog.json").write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(f"Prepared {len(selected)} unique HD sample-qualified feeds across {len(catalog['categories'])} categories.")
