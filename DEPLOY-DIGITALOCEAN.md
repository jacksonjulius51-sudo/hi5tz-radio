# HI5TZ TV / Radio — DigitalOcean migration plan

This branch prepares the existing application for a DigitalOcean deployment. It does not delete or modify the Railway project, its volumes, or its object-storage buckets.

## Current application layout

- `server.js`: Node.js website, admin API, TV app/catalogue routes, radio admin and broadcast-control API (port 3000).
- `broadcast-engine.js`: separate Node.js/FFmpeg process (port 3001); it obtains its playlist/config from the website and publishes audio to Icecast.
- Redis: broadcast-leader lease/coordination for the broadcast engine.
- Icecast: public radio stream endpoint.
- Persistent app storage: `/app/storage` contains station settings, catalogue data, metadata and locally stored uploads.
- S3-compatible object storage: recommended for music/media uploads; DigitalOcean Spaces is compatible with the AWS S3 SDK used by this repository.

## Target architecture

Run these services on a DigitalOcean Droplet using Docker:

1. `app` — build from the repository Dockerfile; publish HTTPS website and TV player through a reverse proxy.
2. `broadcast-engine` — same image, command `node broadcast-engine.js`; keep private.
3. `redis` — private coordination service with persistent volume if required by the chosen Redis configuration.
4. `icecast` — private source endpoint; expose only the public listener mount through HTTPS/reverse proxy.
5. `caddy` (or an equivalent reverse proxy) — automatic TLS for the user's domain.

Use a DigitalOcean Spaces bucket for shared music/media objects. The website and broadcast engine must use the same S3 endpoint, bucket, region and access credentials. Do not store Spaces secrets in Git.

## Required configuration

Set these as deployment environment variables/secrets (values must be generated or supplied during deployment):

### Website service

- `NODE_ENV=production`
- `PORT=3000`
- `ADMIN_USER` and a strong unique `ADMIN_PASSWORD`
- `SESSION_SECRET` (long random secret)
- `PUBLIC_SITE_URL=https://YOUR_DOMAIN`
- `BROADCAST_ENGINE_ENABLED=true`
- `BROADCAST_ENGINE_URL=http://broadcast-engine:3001`
- `BROADCAST_ENGINE_TOKEN` (same random secret on both app and engine)
- `ICECAST_HOST=icecast`
- `ICECAST_PORT=8000`
- `ICECAST_MOUNT=/stream`
- `ICECAST_SOURCE_PASSWORD`
- `LIVE_STREAM_URL=https://YOUR_DOMAIN/radio/stream` (set only after the public listener route is configured)
- `S3_ENDPOINT=https://YOUR_SPACES_REGION.digitaloceanspaces.com`
- `S3_BUCKET=YOUR_SPACES_BUCKET`
- `S3_REGION=YOUR_SPACES_REGION`
- `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` (Spaces access key pair)

### Broadcast engine service

- `PORT=3001`
- `BROADCAST_ENGINE_ACTIVE=true`
- `BROADCAST_ENGINE_TOKEN` (same value as website)
- `BROADCAST_CONFIG_URL=http://app:3000/internal/broadcast/config`
- `ICECAST_HOST=icecast`
- `ICECAST_PORT=8000`
- `ICECAST_MOUNT=/stream`
- `ICECAST_SOURCE_PASSWORD` (same value as Icecast source password)
- `REDIS_HOST=redis`
- `REDIS_PORT=6379`
- The same `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` as the website.

## Migration safety checklist

- Keep Railway services, volumes and buckets intact until the new deployment passes verification.
- Back up Railway persistent volumes and export both existing object-storage buckets before switching DNS.
- Copy station music/media and application JSON state to the new storage; compare file counts and sizes before cutover.
- Set strong new admin/session/broadcast/Icecast credentials. Never commit secrets or paste them into chat.
- Configure Spaces CORS and access policy for the intended app origin and signed media URLs; keep the bucket private unless public access is deliberately required.
- Configure HTTPS, firewall rules, health checks, automatic restart policies, backups and disk monitoring.
- Verify website/admin login, TV catalogue, channel playback, radio Auto DJ, Icecast listener stream, uploads, and restart recovery.
- Build a fresh Android APK only after the final public website URL is stable; the current Android TV shell loads the web app.
- Switch DNS only after the checks pass. Retain Railway as rollback until the new service has run reliably.

## Important

The repository currently has a Node.js Dockerfile, but this plan is not yet a complete one-click deployment. A production Compose stack, Icecast configuration, TLS routing, secrets, Spaces bucket, data transfer and actual DigitalOcean server are still required. Do not advertise the migration as complete until these steps have been deployed and tested.
