# HI5TZ TV 2.0 — DigitalOcean deployment notes

This branch is prepared for a DigitalOcean App Platform **Web Service** built from the repository-root Dockerfile.

## App source
- Repository: `jacksonjulius51-sudo/hi5tz-radio`
- Branch: `hi5tz-tv-2.0-cinematic`
- Source directory: repository root (`/`)
- Dockerfile: `/Dockerfile`

## Web service settings
- Public HTTP port: `8080`
- The Dockerfile sets `PORT=8080` and exposes port `8080`; the Express server reads `process.env.PORT`.
- HTTP health-check path: `/api/status` (GET; should return JSON after the server starts).
- Instance count: start with **1** instance during initial validation. Increase only after measured traffic/load justifies it.
- Do not add a second web-service component for this repository.

## Important before production
- The web service currently serves the HI5TZ TV web player at `/tv-app/` and the catalogue at `/tv-catalog.json`, alongside existing HI5TZ Radio routes. It is not a standalone, completed HI5TZ TV 2.0 release.
- Do not describe the Android app as upgraded or production-ready until a new APK is built against the final DigitalOcean HTTPS URL and passes emulator and physical-TV checks.
- The Android app currently contains a legacy Railway URL. Replace it with the final DigitalOcean app URL through a build-time configuration before publishing the 2.0 APK.
- The existing server writes mutable radio/admin data under `storage/`. App Platform container filesystems are not a durable media library. Before enabling uploads or station-wide AutoDJ in production, configure an external S3-compatible object store and the required secrets; do not rely on local container storage.
- AutoDJ also requires a separately reachable Icecast/broadcast engine and valid credentials. The old Railway-internal Icecast hostname will not resolve from a new DigitalOcean app unless deliberately replaced with a reachable service.
- Keep all secrets in DigitalOcean encrypted environment variables; never commit them to Git.

## Billing safety
Review the instance size and instance count in the DigitalOcean cost summary before creating the app. A two-instance configuration can double the compute charge. Do not create the app if the displayed total exceeds the budget approved by the owner.
