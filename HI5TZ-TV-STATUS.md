# HI5TZ TV — release readiness checkpoint

Last updated: 24 December 2026

## Release status

**NOT READY for public release.** The empty-channel issue was traced to malformed literal `\\n` sequences in `public/tv-app/tv.js`, which prevented the player script from executing. The line breaks were repaired, the script passed `node --check`, asset URLs were cache-busted, and the service-worker cache was bumped. The standard-browser user-agent gate on `/tv-app/` and `/tv-catalog.json` was removed so Android TV browsers and QA browsers are not hidden behind a false 404. Railway browser verification now confirms channel cards render on `/tv-app/`; a separate verifier confirms 3,022 screened feeds and the corrected asset URLs. The public page at `/tv/` correctly says “Coming soon” and does not offer an APK. Railway verified this page on deployment `8d5cf359-d751-4845-91a7-6921e1389a1b`.

The Android APK is built and signed. The Android TV emulator installation/playback smoke test is still running; a physical Android TV installation and playback test has not yet been completed. Do not describe the app as launched or ready until that gate passes.

## Android package

- Application ID: `com.hi5tz.tv`
- Latest CI release build: version `1.0.4`, versionCode `5` (GitHub Actions run `51585495818`, successful signed-release artifact `HI5TZ-TV-Signed-Release`).
- Signed release APK artifact: `HI5TZ-TV-Signed-Release` from run `51585998343` (artifact `17768651042`); build and signing steps succeeded.
- APK contains the HI5TZ TV `MainActivity` WebView launcher and the expected `/tv-app/` URL.
- JAR signature verification passed; signer is the HI5TZ TV self-signed 2048-bit RSA certificate. This is a self-signed developer certificate, not a Play Store identity.
- Android TV smoke testing uses an Android TV system image (`android-tv`, `tv_1080p`) and checks catalogue rendering plus HD playback on up to five distinct channels. Latest workflow run: `51586005943`; in progress at this checkpoint. WebView console diagnostics are included in the run logs.
- Package/signature checks do not prove real-device installation, video decode, background playback, or regional availability.

## Channel screening

- Original catalogue audit: 6,920 unique HTTPS URLs.
- HD FFmpeg sample: 3,277 feeds decoded at 1280×720 or higher.
- Excluded 80 feeds explicitly labelled geo-blocked/region-restricted.
- Android WebView CORS audit: 3,197 feeds checked against the official app origin, including an HLS playlist path and its first media object.
- CORS result: **3,022 passed**. The remaining 175 were not admitted: 90 HTTP failures, 57 missing/incompatible CORS headers, 24 network failures/timeouts, 3 probe errors, and 1 non-HLS response.
- The published catalogue now contains **3,022 unique HD sample-qualified and WebView-CORS-screened feeds across 30 categories**.
- The app player filters for `webviewCorsStatus: "pass"` and hides a URL on that device after a final playback failure. The device-side failure cache key was reset to v2 to clear stale failures from earlier broken player builds; a visible **Restore hidden channels** control now clears the current device's failed-feed list and reloads the catalogue.

## TV-first interface and Android TV launcher

- Added a large-screen / ten-foot layout with larger channel cards, readable controls, stronger D-pad focus outlines, and a five- or six-column grid on wide TVs.
- Added Android TV Leanback launcher category, app icon, and TV banner resources.
- TV fullscreen mode is restricted to actual Android TV devices; phones retain normal system bars.
- The TV app remains a WebView shell around the responsive player. Physical Android TV device testing is still required.

## What these checks do not prove

The FFmpeg sample and CORS test do not prove that every feed continuously broadcasts, that Android WebView actually decodes it, or that it is accessible in Tanzania and the other target regions. They also do not establish distribution rights. Public directory listings are not proof of licensing. Do not bypass DRM, authentication, paywalls, or geographic restrictions.

The catalogue is a screened candidate set, not a list of 3,022 confirmed playable channels.

## Required before public release

1. Install the signed APK on a physical Android TV device and confirm that the TV launcher displays HI5TZ TV, the app opens, the remote navigates the catalogue, and the channel grid loads.
2. Test real video decoding and displayed resolution; target at least 300 unique channels genuinely playable at 720p or higher on the target TV devices.
3. Check access and playback separately across West, Central, East, and Southern Africa; identify provider restrictions and do not list unavailable feeds as working.
4. Confirm rights/authorization for channels intended for distribution.
5. Only after those checks pass, publish the official APK download link on `/tv/`.

## Latest automation

- Full unique-URL audit: GitHub Actions run `51559712033`.
- WebView CORS audit: GitHub Actions run `51579333516`, artifact `17766190227`.
- Filtered catalogue publisher: GitHub Actions run `51580226294`, successful commit `0f056e5dd8da89f94319bd140c1a01795c47250c`.
- Railway deployment of the filtered catalogue and player filter: `8d5cf359-d751-4845-91a7-6921e1389a1b`, SUCCESS.
- Latest TV player/server deployment: `82fc11dd-7fbe-4c19-92b0-985b964f3743`, SUCCESS. Browser verification confirmed the channel grid displays `5Gold`; script verification confirmed asset URLs v6, service-worker cache v8, the recovery button and logic, and more than 3,000 screened feeds.
- Latest Railway deployment of the app and clarified playback disclaimer: `00d5db13-0aec-4422-b5fe-34350d355406`, SUCCESS.
- Railway checks verified that the public page stays “Coming soon” and the app route serves the CORS-screened HD feed catalogue while filtering unscreened entries.


## Android playback failure investigation — 24 December 2026

- Root cause in the player failure policy: every playback error, including a temporary startup/network timeout, was added to the device's permanent hidden-stream list. A 30-second timer treated any still-paused video as a permanent failure. The generic message therefore concealed whether the cause was an upstream timeout, HTTP denial, unsupported codec, or removed source.
- Player update committed in `public/tv-app/tv.js`: startup wait increased to 45 seconds; transient/network timeouts remain retryable and no longer permanently hide a feed; HTTP 403/451, 404/410 and explicit decoder/unsupported-format errors remain excluded on that device. Messages now distinguish access denial, removed sources, device decode failures and connection timeouts.
- Failed-feed local-storage key advanced to v3 so stale v2 entries from the old over-aggressive policy are not carried forward.
- Updated app script cache URL and service-worker cache to force Android clients to receive the corrected player.
- Added the user-provided iptv-org master index URL to the existing deduplicated candidate-import workflow. New feeds still need playback/HD and WebView screening before they can be represented as verified channels.
- Relevant commits: player `62790ef740d0dc2cee0acf72c62a6ae2131bd83b`; app cache `fb371e200b8e48f64737b573bcbdcf36baf04e95`, service worker `17d18a832891437c4ba86611c4347a8ae16c0feb`; master-index intake `dbee178266441a4567c2a78ecf2e9f0d788fe7f7`.
- Validation is still running: Android emulator smoke run `51591936795`; master-index/category import run `51591973785`. The previous emulator run failed because the hosted emulator did not boot (ADB device missing), not because the player JavaScript or APK build failed.
- Important: this change fixes false-positive device blacklisting and improves diagnosis; it cannot repair a broadcaster's offline feed, regional denial, unsupported codec, or missing media segments. Do not claim every stream now plays until actual device playback is verified.


## Latest continuation — 24 December 2026 (HI5TZ TV modern channel experience and import audit)

- Catalogue import workflow run `51627880419` completed successfully: 4,673 source candidates examined, 129 passed importer HLS checks, and 76 were added. The catalogue now contains 6,900 entries. These are catalogue entries/candidates, not 6,900 verified playable channels.
- The 6,920-unique-URL full catalogue audit workflow run `51628602729` is still in progress at the latest check. Job `159582016991` is running its “Audit every unique catalogue URL” step. The candidate-check job completed successfully; the full audit artifact has not yet been produced. The GitHub log-download endpoint returned BlobNotFound, so no final audit results are available yet.
- Candidate-check artifact `17786260080` checked 111 candidates: 51 had an HLS playlist and referenced media response reachable; 60 failed. This batch includes East African and Central African territories (TZ, KE, UG, RW, BI, CD, ET, SO), but does not yet establish West or Southern African coverage. Reachability is not video decode, actual in-app playback, regional access confirmation, or rights approval.
- Example reachable candidates include Mahaasin TV (TZ), Akili Kids!, K24, Inooro TV, Kameme TV (KE), BBS TV and Bukedde TV (UG), TV1 and TV10 (RW), RTNB TV and Buja TV (BI), Baraka Television, EVI TV and Vox Kongo TV (CD), EBS HD and EBS Cinema (ET), and Jubbaland TV (SO). Treat these as candidates only; no automatic approval/promotion to verified catalogue.
- Modern channel UX committed: `public/tv-app/tv.js` commit `58432f64c99527a30d3349f6e7ccbeed5660d034` adds animated opening/connecting window, animated close/exit window, close-channel action and Escape/Backspace handling. `public/tv-app/index.html` commit `a29b4f9b4e5bbd7a01cf7d5f37322d10cd1022dc` adds overlay markup and close control. `public/tv-app/tv.css` commit `2f7c9931ea10b338c5a7e39715d83ce64f28cd80` styles the cinematic transitions and responsive controls. Script and markup were fetched again after commit to confirm the new code and elements are present.
- The catalogue policy metadata is still stale: `policy.targetChannels` remains 300, and its sourceScope/publishRule still use old wording. An update attempt failed with an HTTP/2 body-read error; no successful policy commit is confirmed. Required target remains 3,020+ and four-region African coverage, while only genuinely app-playable, region-available channels may be labelled verified.
- Next actions: wait for run `51628602729` to finish and inspect its full audit artifact; correct the target/policy metadata through a reliable smaller-file or workflow-based edit; expand sourcing specifically for West and Southern Africa; then filter/publish only channels that pass required checks and test actual playback on Android devices.
