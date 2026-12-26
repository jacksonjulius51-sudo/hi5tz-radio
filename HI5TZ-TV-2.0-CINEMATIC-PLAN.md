# HI5TZ TV 2.0 — CINEMATIC ALL QUALITY

Status: project foundation / planning branch. This document is a delivery contract, not a claim that features are already implemented or tested.

## Goals
Build a premium Android TV-first streaming app with a cinematic dark navy and gold visual identity, reliable channel browsing, resilient playback, and a verifiable signed release.

## Non-negotiable product requirements
- Preserve HI5TZ TV branding and supplied official logo/icon assets.
- Keep BBC World News and CNN in the catalogue only when their source URLs are verified, accessible, and authorized for distribution; never fabricate a working feed or bypass DRM, authentication, or geo-restrictions.
- TV-first layout with readable focus states and complete D-pad / remote navigation.
- Full-screen playback with compact icon-only controls; auto-hide controls about four seconds after playback begins; reveal on interaction.
- Double-tap left/right to change channels; remote Up/Down changes channels; OK/Enter toggles controls.
- Hide surrounding browsing UI while watching; remember the last watched channel and offer resume.
- Distinguish connection timeouts, access denial, removed streams, and decoder failures; retry transient failures without permanently hiding a channel.
- Keep metadata and channel availability claims grounded in checks, not illustrative values.

## Quality gates
1. Build reproducibly from a clean checkout.
2. Unit/static checks and JavaScript syntax checks pass.
3. Android TV emulator smoke test boots, installs, opens, renders the catalogue, and tests playback diagnostics.
4. Physical Android TV test confirms launcher visibility, remote controls, playback, and resume.
5. Release APK is signed; verify package ID, version, signer, and checksum.
6. Publish only after playback and rights checks pass. A successful build alone is not a release-quality proof.

## Hosting and deployment
- Target host: DigitalOcean App Platform (web/API) with managed storage/database selected only after estimating media/catalogue needs.
- Do not migrate production traffic or delete the existing Railway project during development.
- Store secrets in the host's encrypted environment settings, never in Git.
- Android app must use the final HTTPS production origin via a single build-time configuration value; remove hard-coded legacy Railway URLs before release.
- Confirm DigitalOcean account region, billing, and resource estimate before creating paid infrastructure.

## Delivery phases
A. Establish hosting and environment configuration.
B. Audit and refactor the existing Android app and web player without losing working functionality.
C. Implement the cinematic UI and agreed playback/remote features.
D. Validate catalogue entries and playback on emulator and physical TV.
E. Produce and verify the signed 2.0 APK and publish release notes/download.

## Current status
A separate branch named `hi5tz-tv-2.0-cinematic` has been created from `main`. No DigitalOcean resources have been created yet. No 2.0 APK is claimed to exist yet.
