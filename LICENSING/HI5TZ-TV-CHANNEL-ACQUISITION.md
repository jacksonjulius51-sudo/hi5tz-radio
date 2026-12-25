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



## Priority partner: SoFast — catalogue request prepared (24 December 2026)

SoFast's current platform/operator catalogue page states that it offers 700+ FAST channels, 1,600+ Premium/Pay TV channels and 450+ local channels, with a combined 2,300+ TV-channel catalogue. It says rights are cleared by territory under one agreement and that delivery can be HLS, DASH or SRT with XMLTV/JSON EPG. Availability is still subject to market-by-market confirmation. Sources: https://www.sofast.tv/catalogue/ and https://www.sofast.tv/for-distributors/index.html.

**Contact:** Contact@sofast.tv | +1 305 466 4141 | https://www.sofast.tv/contact/

**Request for HI5TZ TV:**
- A no-obligation channel shortlist for Tanzania (TZ) and United States (US).
- Prioritise free-to-view FAST channels, African/local channels, Swahili-language content, news, sports, kids, movies and entertainment.
- Confirm each channel's rights for HI5TZ's exact operating model and both territories.
- Confirm whether HI5TZ may embed/play the supplied HLS/DASH stream inside its own website and Android app, and whether ad monetization is allowed.
- Provide test streams, EPG (XMLTV/JSON), logos, metadata, DRM/CORS/authentication requirements, uptime/SLA and geo-blocking details.
- State all setup fees, per-channel or per-subscriber charges, revenue share, minimum commitments, payment terms and trial options.
- Do not assume "free-to-view" means free for HI5TZ to distribute.

SoFast's current catalogue page says platforms can start with a handful of FAST channels or one VOD package and expand later. Its operator page describes modular channel selection and HLS/SRT delivery: https://www.sofast.tv/operators/.

**Other parallel lead:** MwareTV licensing offers pre-integrated FAST and live-TV content with USA and Africa regions: https://mwaretv.com/en/products/licensing. Ask for a comparable TZ + US package and a written quote.

## Additional third-party catalogue and delivery partners (research: 24 December 2026)

These are partner enquiries, not permission to use a consumer app's streams. Ask for an operator/distributor agreement, a channel list cleared for both TZ and US, and approved HLS/DASH endpoints.

### SoFast — strongest large-catalogue lead
- Platform/operator page: https://www.sofast.tv/for-distributors/index.html
- TV distribution: https://www.sofast.tv/tv-distribution/
- FAQ / rights model: https://www.sofast.tv/faq/
- Publicly advertises 2,300+ TV channels, 700+ FAST channels and 450+ local TV channels; HLS, DASH or SRT delivery and XMLTV EPG.
- Its FAQ says channel/territory rights are confirmed market by market and it licenses directly from content owners. Request a TZ + US package, pricing/minimums, permitted in-app playback, ad monetization, stream test credentials, and written confirmation that HI5TZ is an authorized platform operator.
- Do not use consumer-facing URLs or scrape its app.

### MwareTV — Africa + USA content licensing
- Licensing: https://mwaretv.com/en/products/licensing
- Publicly describes pre-integrated live TV and FAST partners, with USA and Africa content regions, and licensing/geo-rights handling.
- Request a small starter package first, with channel-level TZ and US rights, HLS/DASH delivery terms, pricing, EPG, DRM, and test access.

### View TV / Kapang — HLS/SRT partner distribution
- Partner information: https://viewtvx.com/fast-channel-technology-partners/
- Publicly invites technology partners to connect customer channels over HLS or SRT and describes US and international distribution.
- This is primarily a route for channels supplied by a partner or channel owner, not proof of a ready-made free catalogue. Ask whether they can provide a licensed inbound catalogue for HI5TZ and whether onward in-player distribution is permitted.

### Existing FAST Channels TV lead
- Website: https://www.fastchannels.tv/
- Publicly lists 80+ FAST linear channels for streaming platforms, subject to licensing and applicable terms. Request a TZ + US channel schedule, direct player integration permission, fees/revenue share and trial feeds.

## Third-party playlist research — discovery only, not production feed
- Nexonic IPTV: https://nexonic-technologies.github.io/nexonic-iptv/
- Its own tier policy distinguishes broadcaster-published official streams from community playlist streams. Community streams have no rights-holder authorization claim, even if technically checked. Its merged playlists can contain both tiers.
- Use its official tier only as a discovery index for contacting broadcasters; do not import its community tier into HI5TZ or treat "verified" as a distribution licence.
- Reference policy: https://github.com/nexonic-technologies/nexonic-iptv/blob/main/docs/TIERS.md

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

## Requested premium networks — rights verification required (24 December 2026)

HI5TZ has a requested acquisition list for MBC ACTION, MBC2, Warner Bros. branded networks/content, and Sony-branded movie/entertainment channels. These names are acquisition targets only, not available stream feeds.

- MBC Media Solutions' channel profiles describe MBC ACTION and MBC2 as MBC Group channels and identify their programming/market positioning. Public profile material describes MBC ACTION availability in MENA; it does not grant HI5TZ carriage or streaming rights in Tanzania or the United States. Obtain written territory-specific authorization and approved delivery endpoints from MBC Group/MMS.
- A 2023 MBC Group / Warner Bros. Discovery partnership announcement described Warner Bros. film rights for MBC2 in MENA through 2026. That historical arrangement is not evidence of a current HI5TZ licence, nor does it grant rights to operate a Warner Bros. channel. Request a current direct licence from Warner Bros. Discovery or its authorized distributor.
- Sony-branded channels are territory- and package-specific. Confirm the exact channel names, operating company, rights territory, and approved feed with Sony Pictures Networks or its authorized distributor before adding any stream.

Do not extract consumer app endpoints, bypass DRM, or copy protected streams. A channel may be added to the public catalogue only after written redistribution rights, Tanzania/US territory confirmation, and successful HD + Android WebView + in-app playback checks.
