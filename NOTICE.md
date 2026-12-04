# Content and third-party notices

The MIT license covers the project code and original documentation. Dependencies
retain their respective licenses; consult their packages and the lockfile.

## Bundled demonstration assets

- `src/lib/fixtures/synthetic-content.ts` generates original placeholder guides,
  not tourist articles.
- `src/lib/fixtures/wiki-geosearch-*.json` are synthetic API-shaped responses.
  They replace the previously captured responses entirely. Page IDs, QIDs,
  coordinates, lengths, language counts and descriptions are fabricated for tests.
  Some landmark names are real names retained as test labels; these files must
  not be imported as factual content. No Wikipedia article text is bundled.
- `public/fixtures/audio/prueba-{a,b}.mp3` are synthesized test tones, not speech
  or music. Reproduce them with `scripts/generate-audio-fixtures.sh` (ffmpeg).
- App icons (`src/app/icon.svg`, `public/icons/icon*.svg`, and
  `src/app/apple-icon.tsx`) embed the Lucide `route` glyph (ISC). See
  [THIRD_PARTY_LICENSES/Lucide.txt](THIRD_PARTY_LICENSES/Lucide.txt).

## Runtime sources and generated content

MapLibre renders OpenFreeMap tiles based on OpenStreetMap. Keep the existing
map and POI attribution controls and source links. Runtime data and services
have their own terms and licenses; this project's MIT license does not replace
those. See [OpenStreetMap copyright](https://www.openstreetmap.org/copyright),
[OpenFreeMap](https://openfreemap.org/), [Wikimedia terms](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use)
and [Wikidata copyright](https://www.wikidata.org/wiki/Wikidata:Copyright).

Production guide text, generated speech, model weights, voice files and private
content work directories are excluded. Before distributing additional content,
record source URLs, licenses, attribution and the applicable voice/model terms;
a source citation alone does not grant reuse rights. No retired production
guides, their audio or original private Git/GitHub discussions are included.
