# HI5TZ TV — Third-party channel source research
Date: 2026-12-24

## Scope and publishing rule
Research was performed against independent public IPTV directories and public broadcaster listings for Tanzania and East/Central Africa. These are discovery leads only. None of the new feeds below has been verified by decoding video in the HI5TZ Android app from a Tanzanian network during this research session. Do not publish these candidates into the listener-facing catalogue or describe them as working until playback, regional availability, and source authorization are checked.

## Third-party directories reviewed

1. IPTV-org public directory: https://github.com/iptv-org/iptv
   - Tanzania country playlist: https://github.com/iptv-org/iptv/blob/master/streams/tz.m3u
   - Lists Dodoma TV, IBN TV, IBN TV Africa, Mahaasin TV, Tanzania Safari Channel, TBC1, and TBC2.
   - Main public playlist: https://iptv-org.github.io/iptv/index.m3u
   - The project describes itself as a collection of publicly available IPTV channel links and notes that links may be removed by rights holders.

2. FreeIPTV Swahili directory: https://freeiptv.app/language/swa/
   - Lists 24+ Swahili-tagged channels, including Tanzania, Kenya, Burundi, and DRC channels.
   - Tanzania entries and advertised feed URLs:
     - Dodoma TV — https://goliveafrica.media:9998/live/625965017ed69/index.m3u8
     - IBN TV — http://138.68.138.119:8080/live/5a8993709ea19/index.m3u8
     - IBN TV Africa — http://68.183.41.209:8080/live/5d9a537c64b9c/index.m3u8
     - Mahaasin TV — https://mahaasintv.livebox.co.in/mahaasintvhls/mahaasintv.m3u8
     - Tanzania Safari Channel 1080p — https://stream-134630.castr.net/5fe35eae8c53540cab83659a/live_12bb7dc0590211f1951119e8afeb4224/index.m3u8
     - Tanzania Safari Channel 576p — https://stream-134630.castr.net/5fe35eae8c53540cab83659a/live_31dabe40323511f08b8efff0016f3b67/index.m3u8
     - TBC1 1080p — https://stream-134630.castr.net/5fe35eae8c53540cab83659a/live_67aeec90584911f1ab60174d68f7c06e/index.fmp4.m3u8
     - TBC1 alternate — https://tbc.maintek.co/LiveApp/streams/YF43nTzH0duMyUA2130641323343587.m3u8
     - TBC2 1080p — https://stream-134630.castr.net/5fe35eae8c53540cab83659a/live_17ad3c50323511f08f79733d2dd68583/index.fmp4.m3u8
     - TBC2 alternate — https://stream-134630.castr.net/5fe35eae8c53540cab83659a/live_44ed95e05b6d11f18d5d85805abbdd6f/index.m3u8
   - Other East/Central African Swahili-tagged candidates:
     - Kenya: 3 Stones TV, Akili Kids!, CMTv Kenya, GTN TV, Luyaa TV, Mashariki TV, Muugi TV, Ndurumeni TV, Pillar TV, Urejesho TV Africa.
     - Burundi: RTNB TV — https://tv1-stream.rtnb.bi/hls/master.m3u8 ; RTNB Divertissement — https://tv2-stream.rtnb.bi/hls/master.m3u8
     - DRC: Digital Congo TV — http://51.254.199.122:8080/DigitalCongoTV/index.m3u8 ; Mikuba TV — http://51.254.199.122:8080/MIKUBATV/index.m3u8
   - Directory entries and stream URLs are not proof of broadcaster authorization, current availability, or playback in Tanzania.

3. Free-TV/IPTV public playlist: https://github.com/Free-TV/IPTV
   - Additional discovery source for free-to-air channels. Its stated policy emphasizes free channels and quality over quantity; it does not provide a direct new Tanzania feed set in the playlist checked for this research.

4. Public IPTV country directory: https://publiciptv.com/countries
   - Tanzania page: https://publiciptv.com/countries/tz
   - Lists channel names including Wasafi TV, Star TV, TBC1, TBC2, Dodoma TV, IBN TV, Africa TV2, ZBC TV, ZBC 2, Zamaradi TV, Top Plus TV, Furaha TV, and others.
   - The Tanzania category counters show only a small number of stream sources relative to the channel-name listings. Most listed channel names do not have a stream URL shown in the directory; do not treat a name listing as a playable feed.
   - Wasafi TV and Star TV appear as directory entries, but this research did not establish a usable public direct stream URL for either.

## Requested channels: findings
- Wasafi TV: found as a channel-name entry in Public IPTV and in official pay-TV listings; no verified public direct HLS feed found.
- Star TV Tanzania: found as a channel-name entry in Public IPTV; no verified public direct HLS feed found.
- Clouds TV: no verified public direct HLS feed found in the reviewed third-party directories.
- Crown TV Tanzania: no verified public direct HLS feed found in the reviewed third-party directories.
- StarMovie TV / Star Swahili TV: no verified public direct HLS feed found in the reviewed third-party directories.

## Existing HI5TZ TV catalogue comparison
The current repository catalogue contains 6,876 records. The following names from the FreeIPTV Tanzania list were not present under those exact channel names: Dodoma TV, IBN TV, IBN TV Africa, Tanzania Safari Channel, TBC1, and TBC2. Mahaasin TV was already present. Some Kenyan/Burundian/DRC Swahili candidates were also absent. This is a comparison of catalogue names only, not a playback test.

## Required validation before adding
For each candidate, verify:
1. The feed is intentionally public and authorized by the broadcaster/provider for redistribution or embedding.
2. HTTPS/TLS, playlist, and referenced media segments respond consistently.
3. A device/player in Tanzania can actually decode and play continuous video and audio.
4. No geo-block, login, subscription, DRM, or expiring session token is required.
5. Playback is retested after deployment; only then can the channel be marked playable.

Until all checks pass, keep the candidates out of the public channel catalogue. Do not substitute unofficial mirror feeds for the requested premium channels or bypass subscription access.


## HD playback implementation update (2026-12-24)
- HI5TZ TV player now requests adaptive HLS quality rather than capping quality to the player element size. HLS.js is configured to begin in automatic quality mode and permit the source's available higher renditions; its adaptive bitrate logic can step down when bandwidth is insufficient.
- The player status now reports the actual decoded video dimensions and labels 720p as HD, 1080p as Full HD, and 2160p as 4K. Native HLS playback is left to the device's adaptive rendition selection.
- Code commit: 824c3d388c293b2109daed2614fc8955eb5cd660 (public/tv-app/tv.js).
- This does not convert SD broadcasts into HD. The broadcaster must supply a 720p/1080p rendition, and real resolution is shown only after the device begins decoding video. Connection speed, provider rendition availability, codec support, and territory restrictions still apply.
- No candidate channel was promoted into the live catalogue by this UI change. New third-party feeds remain subject to broadcaster authorization and real playback tests from Tanzania.


## 2026-12-24 — HD-only approval gate and modern category navigation

The HI5TZ TV web player now hides every channel unless the catalogue record explicitly confirms all of the following: `rightsVerified: true`, `playbackVerified: true`, `hdVerified: true`, `verifiedTerritories` includes `TZ`, and `verifiedResolution` is at least 720. A reachable HLS manifest, a channel name containing “HD”, or a third-party directory listing is not sufficient evidence. The current imported catalogue does not contain these approval fields, so it will intentionally show an HD-approval-pending state rather than present unverified feeds as playable.

Category navigation has been refreshed with rounded, horizontally scrollable gold-accented chips and more polished channel cards. Categories appear when they contain approved HD channels, ordered with African & Swahili, Sports, Movies, Music, Entertainment and News first. The listener-facing footer now explains the Tanzania HD and rights verification rule. Existing adaptive HLS playback continues to display the actual decoded resolution; no SD feed is upscaled or represented as HD.

**Important current limitation:** no catalogue feed has yet been confirmed as both rights-authorized and actually decoded at 720p or higher in the HI5TZ TV Android app from Tanzania. Do not claim any channel is verified HD until that testing is completed. The strict gate is a quality safeguard, not evidence that the target of 300+ verified HD channels has already been met.


## 2026-12-24 — Priority sports, movies and music catalogue plan

The listener category order is now explicitly prioritised as **Sports & Football → Movies → Music → African & Swahili → remaining categories**. Football coverage is to be grouped by competition: English Premier League, LaLiga, Serie A, Bundesliga, UEFA Champions League / Europa League and other UEFA competitions. Only show a competition badge or live-coverage claim when the channel/provider's current Tanzania rights and actual schedule support it. The target remains at least 300 verified HD channels; more may be added when they pass the same standards.

### Tanzania rights-holder research (not direct stream authorization)
- DStv Tanzania's current package guide describes SuperSport channel coverage of EPL, Champions League, LaLiga and Serie A, and lists SuperSport Premier League Africa, SuperSport LaLiga, SuperSport Football, SuperSport Football Plus Africa, SuperSport Kickoff and SuperSport Swahili. These are subscription services; channel listings do not grant HI5TZ TV an embeddable stream. Source: https://www.dstv.com/en-tz/news/152183/new-dstv-packages-tanzania-complete-guide/
- LaLiga's official announcement confirms Azam TV's non-exclusive Sub-Saharan Africa rights through 2028/29, including Tanzania. Source: https://www.laliga.com/en-AR/news/laliga-and-azamtv-announce-non-exclusive-broadcast-agreement-in-sub-saharian-africa-until-2028-29
- LaLiga's official 2026 announcement also confirms DAZN rights across Sub-Saharan Africa through 2028/29. Availability and subscription terms must be checked for Tanzania. Source: https://www.laliga.com/en-US/news/dazn-expands-its-global-footprint-in-sub-saharan-africa-bringing-every-laliga-ea-sports-match-to-fans-in-the-region-through-2029
- Bundesliga rights reporting lists Azam TV and StarTimes for Tanzania for the 2024–2027 cycle. Reconfirm the current 2026/27 rights and channel lineup with the rights holders before publishing a competition claim. Source: https://football.newstank.ch/article/view/334547/bundesliga-several-tv-rights-deals-in-sub-saharan-africa-for-the-2024-2027-season.html
- DStv's Tanzania guide lists dedicated premium SuperSport channels and package tiers; this is evidence of official subscription distribution, not permission to re-stream. Source: https://www.dstv.com/en-tz/new-dstv-packages/stream/sports/

**Implementation rule:** Do not ingest or redistribute protected pay-TV streams, login-gated feeds, DRM-protected video, or geo-restricted streams. Where no licensed embeddable HD feed exists, present the official provider's app/site as an external viewing option only if permitted, and keep it separate from HI5TZ TV's playable channel catalogue. Do not promise every match or every league based solely on a channel brand name.


## Regional third-party intake automation (2026-12-24)
- Added a scheduled discovery job for the iptv-org Tanzania, Kenya, Burundi and DR Congo country playlists plus its Swahili-language playlist.
- New discoveries are written only to `public/tv-candidates.json`, with source provenance, country/language metadata, and explicit `rightsStatus: unconfirmed`, `playbackStatus: untested`, and `intakeStatus: candidate-only`.
- The job never copies discovered feeds into the listener-facing playable catalogue. It expands the third-party research queue for later HI5TZ Android playback testing from Tanzania.
- Source playlists: https://iptv-org.github.io/iptv/countries/tz.m3u ; https://iptv-org.github.io/iptv/countries/ke.m3u ; https://iptv-org.github.io/iptv/countries/bi.m3u ; https://iptv-org.github.io/iptv/countries/cd.m3u ; https://iptv-org.github.io/iptv/languages/swa.m3u


## 2026-12-24 — International channel coverage kept in scope
- The scheduled category importer reads IPTV-org's worldwide category playlists, not a Tanzania-only playlist. This deliberately keeps international channels from every represented country in the discovery intake across Sports, Movies, Music, News, Kids, Entertainment, Documentary and the other configured categories.
- The importer now tags each new record with `sourceScope: international-global` and `discoveryRegion: worldwide`, and its source label explicitly identifies the global playlist.
- The catalogue is intended to grow beyond 300 channels. International channels are not to be dropped in favour of African-only coverage; keep both worldwide and East/Central African selections.
- The current listener-facing HD gate still requires explicit Tanzania playback and HD verification fields. Global discovery is not proof that a channel works in Tanzania, so candidates remain hidden until those fields are genuinely established.
- Upstream playlist reference: https://iptv-org.github.io/iptv/index.category.m3u and category documentation: https://github.com/iptv-org/iptv/blob/master/PLAYLISTS.md
