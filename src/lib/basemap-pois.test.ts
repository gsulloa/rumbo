import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeOmtFeatureId,
  mergeOsmPois,
  notabilityOf,
  pickProminent,
  omtTagsOf,
  parseBasemapPois,
} from "./basemap-pois.ts";
import { categoryOf, type OsmPoi } from "./overpass.ts";
import type { BasemapFeature, BasemapPoiSnapshot } from "./map-types.ts";

test("decodeOmtFeatureId", () => {
  assert.deepEqual(decodeOmtFeatureId(8074660552), { osmType: "way", osmId: 807466055 });
  assert.deepEqual(decodeOmtFeatureId(35404567491), { osmType: "node", osmId: 3540456749 });
  assert.deepEqual(decodeOmtFeatureId("73569103"), { osmType: "relation", osmId: 7356910 });
  assert.deepEqual(decodeOmtFeatureId(204127062), { osmType: "way", osmId: 20412706 });
  for (const bad of [123450, 123454, -5, 1.5, undefined, "abc"]) {
    assert.equal(decodeOmtFeatureId(bad), null);
  }
});

test("omtTagsOf", () => {
  const mosque = omtTagsOf("place_of_worship", "muslim");
  assert.equal(mosque?.religion, "muslim");
  assert.equal(categoryOf(mosque!), "mezquita");
  assert.equal(categoryOf(omtTagsOf("attraction", "viewpoint")!), "mirador");
  assert.equal(categoryOf(omtTagsOf("castle", "ruins")!), "edificio-historico");
  assert.equal(omtTagsOf("art_gallery", "art"), null);
  assert.equal(omtTagsOf("garden", "garden"), null);
});

const bbox: BasemapPoiSnapshot["bbox"] = [-0.4, 39.4, -0.3, 39.5];
function feat(id: number | undefined, over: Partial<BasemapFeature> = {}, props = {}): BasemapFeature {
  return {
    id,
    lng: -0.35,
    lat: 39.45,
    properties: { name: `P${id}`, class: "museum", subclass: "museum", rank: 5, ...props },
    ...over,
  };
}
function snap(features: BasemapFeature[]): BasemapPoiSnapshot {
  return { bbox, zoom: 15, available: true, features };
}

test("parseBasemapPois filtra y deduplica", () => {
  const r = parseBasemapPois(
    snap([
      feat(101),
      feat(101),
      feat(111, { lng: 5 }),
      feat(121, {}, { name: "" }),
      feat(undefined),
      feat(131, {}, { class: "garden" }),
    ]),
  );
  assert.equal(r.pois.length, 1);
  assert.equal(r.pois[0].osmId, 10);
  assert.equal(r.truncated, false);
});

test("parseBasemapPois limita por rank y conserva name:es", () => {
  const r = parseBasemapPois(
    snap([
      feat(101, {}, { rank: 9 }),
      feat(111, {}, { rank: 1, "name:es": "Uno" }),
      feat(121, {}, { rank: 2 }),
    ]),
    2,
  );
  assert.deepEqual(
    r.pois.map((p) => p.osmId),
    [11, 12],
  );
  assert.equal(r.truncated, true);
  assert.equal(r.pois[0].tags["name:es"], "Uno");
});

const poi = (id: number, over: Partial<OsmPoi> = {}): OsmPoi => ({
  osmType: "node",
  osmId: id,
  name: `n${id}`,
  lat: 1,
  lng: 1,
  category: null,
  tags: {},
  ...over,
});

test("mergeOsmPois", () => {
  const primary = [poi(1, { tags: { name: "a" } })];
  assert.equal(mergeOsmPois(primary, []), primary);
  const m = mergeOsmPois(primary, [
    poi(1, { tags: { website: "https://x.y" }, category: "museo", name: "otro" }),
    poi(2),
  ]);
  assert.equal(m.length, 2);
  assert.equal(m[0].name, "n1");
  assert.deepEqual(m[0].tags, { name: "a", website: "https://x.y" });
  assert.equal(m[0].category, "museo");
  assert.equal(m[1].osmId, 2);
});

test("parseBasemapPois prioriza cercanía al centro", () => {
  const r = parseBasemapPois(
    snap([
      feat(101, { lng: -0.399, lat: 39.401 }, { rank: 1 }),
      feat(111, { lng: -0.351, lat: 39.451 }, { rank: 9 }),
      feat(121, { lng: -0.36, lat: 39.46 }, { rank: 5 }),
    ]),
    2,
  );
  assert.deepEqual(r.pois.map((p) => p.osmId), [11, 12]);
  assert.equal(r.truncated, true);
});

test("notabilityOf cuenta name:xx sin latin/nonlatin", () => {
  assert.equal(
    notabilityOf({
      name: "X",
      "name:en": "X",
      "name:fr": "X",
      "name:latin": "X",
      "name:nonlatin": "",
      name_en: "X",
    }),
    2,
  );
});

test("pickProminent respeta umbral, máximo y orden", () => {
  const pois = [
    poi(1, { name: "b", notability: 4 }),
    poi(2, { name: "a", notability: 4 }),
    poi(3, { name: "c", notability: 2 }),
    poi(4, { name: "d", notability: 9 }),
    poi(5, { name: "e" }),
  ];
  assert.deepEqual([...pickProminent(pois)], ["node/4", "node/2", "node/1"]);
  assert.deepEqual([...pickProminent(pois, 1)], ["node/4"]);
});

test("parseBasemapPois: un POI notorio lejano gana a uno cercano sin traducciones", () => {
  const names = { "name:en": "a", "name:fr": "a", "name:de": "a", "name:it": "a", "name:pt": "a" };
  const r = parseBasemapPois(
    snap([
      feat(101, { lng: -0.351, lat: 39.451 }, {}),
      feat(111, { lng: -0.399, lat: 39.401 }, names),
    ]),
    1,
  );
  assert.deepEqual(r.pois.map((p) => p.osmId), [11]);
  assert.equal(r.pois[0].notability, 5);
});
