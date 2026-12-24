# HI5TZ TV — deployment status

Last updated: 24 December 2026

## Product layout

- The public website at `/tv/` is a download-only landing page.
- The Android app loads the television experience from `/tv-app/`.
- Normal browser requests to the TV interface and `/tv-catalog.json` are blocked. The official Android WebView identifies itself with the `HI5TZTVApp/1.0` user-agent suffix.
- The latest signed Android release is version `1.0.1` (versionCode `2`). The website points to GitHub's latest-release APK URL.
- The app has worldwide categories, channel search, HLS playback, and paginates the catalogue in batches of 100 to keep Android WebView responsive.

## Published catalogue snapshot

- **6,876 channels across 30 categories** are published in `public/tv-catalog.json`. All 6,876 entries have unique IDs, HTTPS stream URLs, `listingType: public-directory`, and `technicalStatus: manifest-reachable`.
- Current category counts: Sports 219; Movies 425; Entertainment 570; News 720; Kids 219; Documentary 135; Music 494; Animation 85; Auto 20; Business 44; Classic 59; Comedy 112; Cooking 44; Culture 93; Education 100; Family 25; General 1,616; Legislative 94; Lifestyle 65; Outdoor 33; Public 2; Relax 9; Religious 547; Science 7; Series 318; Shop 55; Travel 22; Weather 16; Other/undefined 693; African 35.
- Main categories include sports, movies, entertainment, news, kids, documentary, music and African channels, plus additional public directory categories.
- The first import checked 9,627 candidates: 7,063 passed automated HLS playlist/media-object reachability checks and 6,633 were added to the original 45. A follow-up sweep checked 2,548 remaining candidates; 159 passed and 156 more were added, bringing the published total to 6,834 before the final successful import and normalization.
- Every published entry in this snapshot uses an HTTPS stream URL, `listingType: public-directory`, `technicalStatus: manifest-reachable` and worldwide territory `*`. No country-origin filter is applied.

## What the stream check means

`manifest-reachable` means an HTTPS HLS playlist and a referenced child playlist or media object responded to automated checks. It does **not** prove that the Android player successfully decodes every feed, that a broadcaster has granted redistribution rights, or that the provider will serve every country/device. Actual playback can vary or stop when a third-party provider changes its feed.

Do not bypass DRM, authentication, paywalls or geographic/access controls. Public directory availability is not proof of a distribution licence; confirm channel rights and provider terms before commercial redistribution.

## Deployment and persistence

- Railway serves the download website and app-only TV route.
- At startup, `server.js` merges the deployed public catalogue into Railway's persistent `storage/tv-catalog.json`, preserving admin-added channels and applying stable ID repairs.
- The worldwide import workflow now preserves the expensive probe result, merges it into the latest `main`, and retries concurrent Git pushes. The latest import/publish run completed successfully; its log confirmed a successful merge/push.
- App and catalogue deployment commit: `9e4faadd02935ff12800754be5095ac6a712f390`. Railway production deployment for that commit: SUCCESS. The status-document update is also being deployed.
- Latest signed Android APK build and release workflow completed successfully. Download: https://github.com/jacksonjulius51-sudo/hi5tz-radio/releases/latest/download/app-release.apk
- The signed APK is published as a unique immutable GitHub release; the website uses `/releases/latest/download/app-release.apk`.

## Verification

Railway checks have confirmed that the website renders the download page, the TV route/catalogue are blocked to a normal browser, the app user-agent can retrieve the app route/catalogue, the TV JavaScript parses, and the channel pagination is present. HLS reachability checks are not a substitute for in-app video-decoding tests.
