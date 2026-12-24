# HI5TZ TV — African regional sourcing leads

Updated: 24 December 2026

## Purpose

Expand discovery beyond the existing East/Central-heavy candidate batch. Target West, Central, East and Southern Africa. A directory entry or a broadcaster app is a discovery lead only; it is not an importable stream and must never be counted as playable until the actual feed passes the HI5TZ checks.

## West Africa leads

- Senegal: RTS and other Senegalese broadcasters are listed as free-live destinations by Everon TV. Verify each channel against the broadcaster's own site and confirm whether an openly accessible HLS/DASH feed is actually published.
- Côte d'Ivoire: RTI is listed as a free-live destination by Everon TV. Treat as a lead, not a verified stream.
- Ghana: Atinka and Mindset appear in the GIA TV channel directory. Confirm the broadcaster's official distribution route before any stream is considered.
- Nigeria: Arise News, ACNN, AMC 4/5/6 and Loveworld TV appear in the GIA TV directory. Check official broadcaster pages for publicly offered streams and territory terms.

## Central Africa leads

- Cameroon: CRTV is listed as a free-live destination by Everon TV. Confirm official live endpoints and test availability without bypassing restrictions.
- Republic of the Congo / DR Congo: B ONE TV (Congo) and several DRC outlets appear in the GIA TV directory. Resolve country identity carefully; do not merge Republic of the Congo and DR Congo entries.

## East Africa leads

- Existing candidate artifact already contains leads from Tanzania, Kenya, Uganda, Rwanda, Burundi, Ethiopia and Somalia. Keep the 51 HLS-reachable records as candidates only; the 60 failed records should not be promoted.
- Recheck official broadcaster websites for streams rather than relying only on third-party re-streams.

## Southern Africa leads

- South Africa: SABC+ and SABC News provide official free streaming routes, but availability and terms may be platform-specific. Afree TV and AVO TV are African free-to-air platforms worth evaluating for partnership, permitted embedding, or an approved distribution feed—not sources from which to scrape protected streams.
- Malawi: MBC Digital / MBC Plus and Zodiak TV publish live broadcasts through their official social channels and apps. Those are useful discovery/partnership contacts; they are not direct HLS URLs until a broadcaster explicitly exposes one.
- Zambia, Botswana, Namibia, Mozambique, Lesotho and Eswatini remain priority countries for further official-source discovery.

## Directory and platform discovery references

- IPTV-org master playlist: https://iptv-org.github.io/iptv/index.m3u — candidate discovery source already integrated into the importer; it is not a rights grant or playback guarantee.
- GIA TV channel directory: https://gia.tv/package-channels.php?id=40 — useful for country/channel discovery; do not copy protected player URLs.
- Everon TV African broadcaster guide: https://www.everon.tv/?country=uk — lists broadcaster destinations such as RTS Senegal, RTI Côte d'Ivoire and CRTV Cameroon.
- AVO TV: https://www.avo.tv/ — Africa-focused free-to-air platform; investigate official distribution/partner options.
- SABC official site: https://www.sabc.co.za/sabc/ — official South African broadcaster information and SABC+ access.
- JollofTV: https://www.jolloftv.com/about — Africa-focused directory/platform describing its channel sources; use for discovery and broadcaster contact, not feed extraction.
- Squid TV Africa: https://www.squidtv.net/africa/ — country-level broadcaster discovery index.

## Admission gates (do not weaken)

1. Resolve the channel identity, country and category.
2. Confirm the broadcaster/provider publishes the stream for public access and determine applicable territory limits.
3. Test the HTTPS HLS playlist and referenced media object.
4. Decode a real sample with FFmpeg and record the measured resolution; HD means at least 1280×720.
5. Run the Android WebView CORS check against the actual HI5TZ app origin.
6. Test playback inside the Android app on the target network/device and record the country/territory.
7. Only then mark the channel verified/playable. Candidate count, HTTP reachability, directory listings and third-party app catalogues are not substitutes for these gates.

## Current gap

The recent 111-candidate batch reached 51 playlist-and-segment responses and 60 failures, with examples from East and Central Africa. It did not demonstrate West or Southern Africa coverage. Do not claim four-region coverage until verified country-level results exist. The full 6,900-entry catalogue audit remains the source of the next broad technical screening report.
