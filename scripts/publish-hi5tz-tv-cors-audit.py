#!/usr/bin/env python3
"""Publish only feeds that pass the current full-catalogue HD decode and Android WebView CORS audits."""
import hashlib
import io
import json
import os
import re
import zipfile
from pathlib import Path

import requests

API = "https://api.github.com"
REPOSITORY = os.environ["GITHUB_REPOSITORY"]
TOKEN = os.environ["GITHUB_TOKEN"]
HEADERS = {
    "Authorization": f"Bearer {TOKEN}",
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
}
AUDIT_NAME = "HI5TZ TV stream checks and full catalogue audit"
AUDIT_ARTIFACT_NAME = "hi5tz-tv-full-catalog-audit"
AUDIT_PATH = Path("tv-catalog-audit-results.json")
CORS_PATH = Path("tv-webview-cors-results.json")
CATALOG_PATH = Path("public/tv-catalog.json")


def api_get(url, binary=False):
    response = requests.get(url, headers=HEADERS, timeout=180)
    response.raise_for_status()
    return response.content if binary else response.json()


def load_audit_report(catalog_count, unique_url_count):
    event_path = os.environ.get("GITHUB_EVENT_PATH")
    event = {}
    if event_path and Path(event_path).exists():
        event = json.loads(Path(event_path).read_text(encoding="utf-8"))
    workflow_run = event.get("workflow_run") or {}
    requested_run_id = workflow_run.get("id")

    runs = api_get(f"{API}/repos/{REPOSITORY}/actions/runs?per_page=100")
    candidates = []
    for run in runs.get("workflow_runs", []):
        if run.get("name") != AUDIT_NAME:
            continue
        if run.get("status") != "completed" or run.get("conclusion") != "success":
            continue
        if requested_run_id and int(run.get("id", 0)) != int(requested_run_id):
            continue
        candidates.append(run)

    candidates.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    for run in candidates:
        artifacts = api_get(
            f"{API}/repos/{REPOSITORY}/actions/runs/{run['id']}/artifacts?per_page=100"
        )
        artifact = next(
            (x for x in artifacts.get("artifacts", [])
             if x.get("name") == AUDIT_ARTIFACT_NAME and not x.get("expired")),
            None,
        )
        if not artifact:
            continue
        blob = api_get(
            f"{API}/repos/{REPOSITORY}/actions/artifacts/{artifact['id']}/zip",
            binary=True,
        )
        with zipfile.ZipFile(io.BytesIO(blob)) as archive:
            names = [n for n in archive.namelist() if n.endswith(".json")]
            if not names:
                continue
            report = json.loads(archive.read(names[0]))
        if (int(report.get("catalogEntries", -1)) != catalog_count or
                int(report.get("uniqueHttpsUrls", -1)) != unique_url_count):
            continue
        return report, run, artifact

    raise SystemExit(
        "No successful full-catalogue audit artifact matches the current catalogue "
        f"({catalog_count} entries / {unique_url_count} unique HTTPS URLs). Refusing to publish."
    )


def slug(value):
    value = re.sub(r"[^a-z0-9]+", "-", str(value or "channel").lower()).strip("-")
    return value[:64] or "channel"


def main():
    if not CATALOG_PATH.exists() or not CORS_PATH.exists():
        raise SystemExit("Catalogue or current WebView CORS report is missing.")

    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    current_channels = [
        (category, channel)
        for category in catalog.get("categories", [])
        for channel in category.get("channels", [])
    ]
    current_urls = {
        str(channel.get("streamUrl") or "").strip()
        for _, channel in current_channels
        if str(channel.get("streamUrl") or "").strip().startswith("https://")
    }
    catalog_count = len(current_channels)
    unique_url_count = len(current_urls)

    cors_report = json.loads(CORS_PATH.read_text(encoding="utf-8"))
    cors_results = cors_report.get("results", [])
    cors_urls = {
        str(item.get("url") or "").strip()
        for item in cors_results
        if item.get("status") == "cors-ok" and item.get("url")
    }
    if int(cors_report.get("totalUniqueUrls", -1)) != unique_url_count:
        raise SystemExit("CORS report does not cover the current catalogue; refusing to publish.")

    audit, audit_run, audit_artifact = load_audit_report(catalog_count, unique_url_count)
    cors_run_id = os.environ.get("GITHUB_RUN_ID", "")
    cors_artifact_id = os.environ.get("CORS_ARTIFACT_ID", "")

    selected = []
    seen_urls = set()
    geo_pattern = re.compile(r"geo.?blocked|region.?restricted", re.I)
    for item in audit.get("results", []):
        url = str(item.get("url") or "").strip()
        if not url or url in seen_urls or url not in cors_urls:
            continue
        if item.get("status") != "working-sample":
            continue
        resolution = item.get("sampleResolution") or []
        if len(resolution) < 2:
            continue
        try:
            width, height = int(resolution[0] or 0), int(resolution[1] or 0)
        except (TypeError, ValueError):
            continue
        if width < 1280 or height < 720:
            continue
        # Android WebView's broadly supported HLS path is H.264 video + AAC audio.
        # FFmpeg can decode more formats than the Android device/browser can play,
        # so do not publish feeds whose sampled codec is not browser-compatible.
        codecs = item.get("sampleCodecs") or {}
        if codecs.get("video") != "h264" or codecs.get("audio") not in (None, "aac"):
            continue
        if not url.startswith("https://") or geo_pattern.search(str(item.get("name", ""))):
            continue
        territories = item.get("territories") or ["*"]
        if "*" not in territories and "TZ" not in territories:
            continue
        seen_urls.add(url)
        selected.append(item)

    if len(selected) < 300:
        raise SystemExit(
            f"Only {len(selected)} feeds passed HD decode + WebView CORS + territory checks; "
            "refusing to publish an unexpectedly small catalogue."
        )

    labels = {
        "sports": "Sports & Football", "movies": "Movies", "music": "Music",
        "african": "African & Swahili", "entertainment": "Entertainment",
        "news": "News", "kids": "Kids & Family", "documentary": "Documentaries",
        "animation": "Animation", "auto": "Auto", "business": "Business",
        "classic": "Classic TV", "comedy": "Comedy", "cooking": "Cooking",
        "culture": "Culture", "education": "Education", "family": "Family",
        "general": "General", "legislative": "Public Affairs", "lifestyle": "Lifestyle",
        "outdoor": "Outdoor", "public": "Public TV", "relax": "Relaxation",
        "religious": "Religious", "science": "Science", "series": "Series",
        "shop": "Shopping", "travel": "Travel", "weather": "Weather",
        "undefined": "Other Channels",
    }
    order = list(labels)
    grouped = {}
    used_ids = set()
    for item in selected:
        category = str(item.get("category") or "undefined").lower()
        if category not in labels:
            category = "undefined"
        base_id = str(item.get("id") or slug(item.get("name")))
        channel_id = base_id
        if channel_id in used_ids:
            channel_id = f"{slug(item.get('name'))}-{category}-{hashlib.sha256(item['url'].encode()).hexdigest()[:8]}"
        while channel_id in used_ids:
            channel_id += "x"
        used_ids.add(channel_id)
        width, height = item["sampleResolution"][:2]
        grouped.setdefault(category, []).append({
            "id": channel_id,
            "name": str(item.get("name") or "Channel"),
            "category": category,
            "streamUrl": item["url"],
            "territories": item.get("territories") or ["*"],
            "source": "HI5TZ TV full-catalogue audit + Android WebView CORS audit",
            "listingType": "public-directory",
            "technicalStatus": "manifest-reachable",
            "languages": [],
            "sampleResolution": f"{int(width)}x{int(height)}",
            "webviewCorsStatus": "pass",
            "webviewCorsRunId": cors_run_id,
            "webviewCorsArtifactId": cors_artifact_id,
            "note": (
                "A short FFmpeg sample decoded at 1280x720 or higher and the HLS playlist "
                "plus first media object passed Android WebView CORS. Actual continuous "
                "broadcast, Android device playback, regional availability and licensing "
                "are not proven by these checks."
            ),
        })

    catalog["version"] = 2
    catalog["updatedAt"] = __import__("datetime").datetime.now(
        __import__("datetime").timezone.utc
    ).strftime("%Y-%m-%d")
    policy = catalog.setdefault("policy", {})
    policy["rightsRequired"] = policy.get("rightsRequired", "licensed")
    policy["targetChannels"] = 3020
    policy["defaultTerritory"] = "TZ"
    policy["listingMode"] = "public-third-party-directory-hd-and-webview-cors-screened"
    policy["coverageRegions"] = [
        "West Africa", "Central Africa", "East Africa", "Southern Africa"
    ]
    policy["sourceScope"] = (
        "Africa-wide catalogue target of 3,020+ channel entries across West, Central, "
        "East and Southern Africa. Worldwide public directories may be used for discovery; "
        "country and territory availability must be recorded and respected."
    )
    policy["publishRule"] = (
        "Publish only feeds that passed a short FFmpeg sample at 1280x720 or higher, "
        "an Android WebView CORS check of the HLS playlist and first media object, and "
        "the catalogue territory check. These checks do not prove continuous programming, "
        "actual in-app playback, regional access or broadcast licensing. Never bypass DRM, "
        "authentication, paywalls or geo-restrictions."
    )
    policy["rightsNotice"] = policy.get(
        "rightsNotice",
        "Public directory listing is not proof of broadcast rights. Only streams with "
        "appropriate authorization should be distributed; remove feeds on rights complaints.",
    )

    geo_excluded = sum(
        1 for item in audit.get("results", [])
        if geo_pattern.search(str(item.get("name", "")))
    )
    audit_meta = {
        "runId": str(audit_run["id"]),
        "artifactId": str(audit_artifact["id"]),
        "uniqueUrlsAudited": unique_url_count,
        "hdSamplePassedBeforeGeoExclusion": int(audit.get("resolutionVerified720pOrHigher", 0)),
        "geoBlockedLabelledExcluded": geo_excluded,
        "publishedUniqueFeeds": len(selected),
        "webviewCorsRunId": cors_run_id,
        "webviewCorsArtifactId": cors_artifact_id,
        "webviewCorsPassed": len(cors_urls),
        "webviewCorsCounts": cors_report.get("counts", {}),
    }
    catalog["audit"] = audit_meta
    catalog["categories"] = [
        {"id": key, "label": labels[key], "channels": grouped[key]}
        for key in order if grouped.get(key)
    ]
    CATALOG_PATH.write_text(
        json.dumps(catalog, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(json.dumps({
        "auditRunId": audit_run["id"],
        "corsRunId": cors_run_id,
        "catalogEntriesAudited": catalog_count,
        "webviewCorsPassed": len(cors_urls),
        "publishedHdAndCorsFeeds": len(selected),
        "categories": len(catalog["categories"]),
        "resolutionVerified720pOrHigher": audit_meta["hdSamplePassedBeforeGeoExclusion"],
        "geoBlockedLabelledExcluded": geo_excluded,
        "policyTargetChannels": policy["targetChannels"],
        "coverageRegions": policy["coverageRegions"],
    }, indent=2))


if __name__ == "__main__":
    main()
