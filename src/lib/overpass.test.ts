import { test } from "node:test";
import assert from "node:assert/strict";
import {
  OVERPASS_DEFAULT_URL,
  OVERPASS_FALLBACK_URLS,
  TtlLruCache,
  bboxOfCells,
  buildOverpassQuery,
  categoryOf,
  cellsForBbox,
  fetchFailureAction,
  osmPlaceInputSchema,
  osmSlug,
  overpassRemarkError,
  parseOverpass,
  parseOverpassEndpoints,
  safeHttpUrl,
  snapBbox,
  wikipediaUrl,
} from "./overpass.ts";

test("buildOverpassQuery: bbox, filtros y límite", () => {
  const q = buildOverpassQuery([-0.38, 39.47, -0.37, 39.48]);
  assert.ok(
    q.includes(
      "[out:json][timeout:15][bbox:39.47000,-0.38000,39.48000,-0.37000]",
    ),
  );
  assert.ok(q.includes('nwr["amenity"="place_of_worship"]["name"];'));
  assert.ok(q.endsWith("out center tags 300;"));
  const park = buildOverpassQuery([-0.38, 39.47, -0.37, 39.48], ["park"]);
  assert.ok(park.includes('nwr["leisure"="park"]["name"];'));
  assert.ok(!park.includes("place_of_worship"));
  assert.throws(() => buildOverpassQuery([-0.37, 39.47, -0.38, 39.48]));
});

test("parseOverpass: node, way con center, descartes y whitelist", () => {
  const pois = parseOverpass({
    elements: [
      {
        type: "node",
        id: 1,
        lat: 39.47,
        lon: -0.37,
        tags: { name: " Catedral ", amenity: "place_of_worship", foo: "x" },
      },
      {
        type: "way",
        id: 2,
        center: { lat: 39.48, lon: -0.36 },
        tags: { name: "Torres", historic: "city_gate" },
      },
      {
        type: "node",
        id: 3,
        lat: 39.47,
        lon: -0.37,
        tags: { amenity: "place_of_worship" },
      },
      { type: "way", id: 4, tags: { name: "Sin centro" } },
      {
        type: "node",
        id: 1,
        lat: 39.47,
        lon: -0.37,
        tags: { name: "Duplicado" },
      },
    ],
  });
  assert.equal(pois.length, 2);
  assert.equal(pois[0].name, "Catedral");
  assert.equal(pois[0].category, "iglesia");
  assert.deepEqual(Object.keys(pois[0].tags).sort(), ["amenity", "name"]);
  assert.equal(pois[1].lat, 39.48);
  assert.equal(pois[1].category, "puerta-muralla");
  assert.deepEqual(parseOverpass({ nada: 1 }), []);
});

test("categoryOf", () => {
  assert.equal(
    categoryOf({ amenity: "place_of_worship", religion: "jewish" }),
    "sinagoga",
  );
  assert.equal(
    categoryOf({ amenity: "place_of_worship", religion: "muslim" }),
    "mezquita",
  );
  assert.equal(categoryOf({ tourism: "museum" }), "museo");
  assert.equal(categoryOf({ tourism: "viewpoint" }), "mirador");
  assert.equal(categoryOf({ historic: "castle" }), "edificio-historico");
  assert.equal(categoryOf({ tourism: "attraction" }), null);
});

test("snapBbox y celdas", () => {
  const b: [number, number, number, number] = [
    -0.3763, 39.4699, -0.3651, 39.4788,
  ];
  const snapped = snapBbox(b);
  assert.deepEqual(snapped, [-0.38, 39.46, -0.36, 39.48]);
  assert.deepEqual(snapBbox([-0.3762, 39.4691, -0.3652, 39.4787]), snapped);
  const cells = cellsForBbox(snapped);
  assert.equal(cells.length, 4);
  assert.deepEqual(bboxOfCells(cells), snapped);
});

test("osmSlug", () => {
  assert.equal(
    osmSlug("Torres de Serranos", "way", 123),
    "torres-de-serranos-osm-way-123",
  );
  assert.equal(osmSlug("東京", "node", 5), "osm-node-5");
  assert.equal(
    osmSlug("Plaça de la Mare de Déu", "node", 9),
    "placa-de-la-mare-de-deu-osm-node-9",
  );
});

test("URLs seguras", () => {
  assert.equal(
    wikipediaUrl("es:Torres de Serranos"),
    "https://es.wikipedia.org/wiki/Torres_de_Serranos",
  );
  assert.equal(wikipediaUrl("basura"), null);
  assert.equal(safeHttpUrl("javascript:alert(1)"), null);
  assert.ok(safeHttpUrl("https://example.com"));
});

test("TtlLruCache", () => {
  let t = 0;
  const c = new TtlLruCache<number>(2, 100, () => t);
  c.set("a", 1);
  t = 150;
  assert.equal(c.get("a"), undefined);
  t = 0;
  c.set("a", 1);
  c.set("b", 2);
  c.get("a");
  c.set("c", 3);
  assert.equal(c.has("b"), false);
  assert.equal(c.has("a"), true);
  assert.equal(c.has("c"), true);
});

test("osmPlaceInputSchema", () => {
  const ok = {
    osmType: "node",
    osmId: 1,
    name: "X",
    lat: 1,
    lng: 2,
    category: null,
    tags: {},
  };
  assert.ok(osmPlaceInputSchema.safeParse(ok).success);
  assert.equal(
    osmPlaceInputSchema.safeParse({ ...ok, tags: { foo: "x" } }).success,
    false,
  );
});

test("overpassRemarkError", () => {
  assert.equal(
    overpassRemarkError({
      elements: [],
      remark: 'runtime error: Query timed out in "query" at line 3',
    }),
    true,
  );
  assert.equal(
    overpassRemarkError({
      elements: [],
      remark: "runtime error: Query ran out of memory",
    }),
    true,
  );
  assert.equal(overpassRemarkError({ elements: [] }), false);
  assert.equal(
    overpassRemarkError({ elements: [], remark: "something harmless" }),
    false,
  );
  assert.equal(overpassRemarkError(null), false);
});

test("parseOverpassEndpoints: default, lista, inválidos y duplicados", () => {
  const defaults = [OVERPASS_DEFAULT_URL, ...OVERPASS_FALLBACK_URLS];
  assert.deepEqual(parseOverpassEndpoints(undefined), defaults);
  assert.deepEqual(parseOverpassEndpoints(""), defaults);
  assert.deepEqual(
    parseOverpassEndpoints(" https://a.example/api/interpreter , https://b.example/api/interpreter "),
    ["https://a.example/api/interpreter", "https://b.example/api/interpreter"],
  );
  assert.deepEqual(
    parseOverpassEndpoints("http://a.example/x,nope,https://a.example/x,https://a.example/x"),
    ["https://a.example/x"],
  );
  assert.deepEqual(parseOverpassEndpoints("http://solo-http.example"), defaults);
});

test("fetchFailureAction", () => {
  assert.equal(fetchFailureAction(true), "ignore");
  assert.equal(fetchFailureAction(false), "next-mirror");
});
