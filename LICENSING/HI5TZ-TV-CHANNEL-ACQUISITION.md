# HI5TZ TV — licensed channel acquisition

## Approved policy
- Intended playback markets: Tanzania (TZ) and United States (US).
- Distribution model: licensed channels only.
- Catalogue target: 300+; this is a target, never a reason to include an unlicensed or unplayable feed.
- Public playlists and unverified channel URLs are not approved sources.

## Partner lead: FAST Channels TV
- Website: https://www.fastchannels.tv/fast-channel-distribution
- Catalogue: https://www.fastchannels.tv/catalog
- Contact: info@fastchannels.tv
- Public offer: 80+ FAST linear channels across movies, sports, documentaries, news, lifestyle and entertainment. Rights, territories, fees and delivery are subject to agreement.
- Request channel-by-channel rights for both TZ and US, direct HLS/DASH embedding permission, commercial terms, EPG metadata, DRM/CORS requirements, uptime/SLA and test feeds.

## Partner lead: Pluto TV
- Website: https://pluto.tv/partners
- Distribution enquiries: distributionqueries@pluto.tv
- Partner enquiries: partnerinquiries@pluto.tv
- Request an authorized distribution relationship and written permission for in-player integration in both markets. Consumer access or a public endpoint is not redistribution permission.

## Per-channel approval checklist
1. Signed agreement, licence schedule or written authorization from the rights holder or authorized distributor.
2. Explicit rights for HI5TZ's service model in both Tanzania and the USA, including advertising/monetization rights if applicable.
3. Written permission for playback inside HI5TZ's own web player.
4. Approved HTTPS stream endpoint and authentication/DRM/CORS specifications.
5. Successful timestamped playback tests from Tanzania and a US test vantage.
6. Licence start/end dates and a suspension process on expiry or breach.

## Partner enquiry draft

Subject: Licensing enquiry — HI5TZ TV streaming platform (Tanzania + USA)

Hello,

We operate HI5TZ, a digital media platform based in Tanzania, and are developing HI5TZ TV, a licensed streaming television service for viewers in Tanzania/East Africa and the United States.

We are interested in licensing a broad channel package, prioritising live sports, football, movies, entertainment, news, documentaries and African programming. Our long-term catalogue target is 300+ channels, subject to availability and rights.

Could you please share your channel catalogue and channel-by-channel rights availability for Tanzania and the United States; whether direct HLS/DASH delivery and playback inside our own web player are permitted; commercial terms and minimum commitments; technical specifications, DRM/CORS requirements, EPG support, uptime commitments; and the legal entity and documents required for onboarding?

We will only publish channels covered by a written licence and successfully verified for playback in both markets.

Kind regards,
HI5TZ TV Partnerships
[Legal company name]
[Business email]
[Business address]

## Current implementation state
`public/tv-catalog.json` contains category placeholders and zero channels until licensing is secured. The Admin TV player filters channel records and only renders channels with licence evidence and passed playback checks for both TZ and US. Never populate it with IPTV-org playlists, public stream URLs, consumer app URLs or subscription credentials.