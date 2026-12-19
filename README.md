# HI5TZ Radio starter website

A navy/royal-blue/gold listener website and an admin dashboard, using the supplied station logo.

## Run locally
1. Install Node.js 18 or newer.
2. Copy `.env.example` to `.env` and set a strong admin password and session secret.
3. Run `npm install`.
4. Run `npm start`.
5. Open `http://localhost:3000` for listeners and `http://localhost:3000/admin.html` for admin.

Default local login is `admin` / `change-this-password` unless changed in `.env`. Change it before exposing the site publicly.

## Music upload
The server accepts audio files and enforces a **3 GB total library limit**. Files are stored in `storage/music`; metadata is in `storage/tracks.json`. Configure your reverse proxy and hosting upload/body limits to allow large uploads, and ensure the server disk has sufficient free space. For production, use resumable/chunked uploads and object storage for reliability with very large files.

## Important broadcast limitation
The Auto DJ in this starter plays the uploaded playlist in each listener's browser. It is not yet one synchronized station-wide stream. A true radio broadcast (including a working Go LIVE function and one common stream for all listeners) requires a streaming service such as an Icecast-compatible host, plus a server-side Auto DJ/encoder. Add its public listener URL as `LIVE_STREAM_URL` and connect a properly secured DJ/encoder workflow before claiming the station is live. Do not put an Icecast source password in browser code.

## Before public launch
- Use HTTPS.
- Set strong environment secrets and secure session cookies.
- Add rate limiting, CSRF protection, backups, monitoring and an admin password reset process.
- Confirm music licensing/streaming rights for every track.
- Configure hosting/proxy limits and storage for 3 GB or more.
