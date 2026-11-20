import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildGeosearchUrl,
  matchWikiToOsm,
  parseWikiGeosearch,
  selectWikiHighlights,
  wikiCellCenter,
  wikiCellKey,
  wikiCellsForBbox,
  wikiLabel,
  wikiMissingCells,
  wikiPlaceInputSchema,
  wikiSlug,
} from "./wiki-geosearch.ts";
import type { OsmPoi } from "./overpass.ts";

const page = (pageid: number, title: string, type?: string, lat = 39.47, lon = -0.37, length = 100) => ({
  pageid,
  title,
  length,
  coordinates: [{ lat, lon, ...(type ? { type } : {}) }],
  pageprops: { wikibase_item: `Q${pageid}` },
});

const fixture = {
  query: {
    pages: [
      page(1, "Valencia", "city(800000)"),
      page(2, "Fallas de Valencia"),
      page(3, "Estación de Xàtiva (Metrovalencia)"),
      page(4, "Sitio de Valencia (1101-1102)"),
      page(5, "Lonja de la Seda", "landmark", 39.4744, -0.3786, 500),
      page(6, "Torres de Serranos", undefined, 39.4793, -0.3763, 900),
      { pageid: 7, title: "Sin coordenadas" },
    ],
  },
};

test("parseWikiGeosearch filtra ruido y páginas inválidas", () => {
  const r = parseWikiGeosearch(fixture);
  assert.deepEqual(r.map((p) => p.title), ["Lonja de la Seda", "Torres de Serranos"]);
  assert.equal(r[0].wikidata, "Q5");
  assert.deepEqual(parseWikiGeosearch({}), []);
});

test("selectWikiHighlights ordena por length y filtra por bbox", () => {
  const r = parseWikiGeosearch(fixture);
  assert.deepEqual(
    selectWikiHighlights(r, [-0.4, 39.4, -0.3, 39.5]).map((p) => p.title),
    ["Torres de Serranos", "Lonja de la Seda"],
  );
  assert.deepEqual(selectWikiHighlights(r, [-0.4, 39.4, -0.3, 39.476]).map((p) => p.title), [
    "Lonja de la Seda",
  ]);
  assert.equal(selectWikiHighlights(r, [-0.4, 39.4, -0.3, 39.5], 1).length, 1);
});

test("wikiCellsForBbox: celda central primero, tope y truncated", () => {
  const bbox: [number, number, number, number] = [-0.45, 39.42, -0.3, 39.52];
  const all = wikiCellsForBbox(bbox, 100);
  assert.equal(all.truncated, false);
  assert.equal(all.cells[0], wikiCellKey(39.47, -0.375));
  const cut = wikiCellsForBbox(bbox, 2);
  assert.equal(cut.cells.length, 2);
  assert.equal(cut.truncated, true);
  assert.deepEqual(cut.cells, all.cells.slice(0, 2));
});

test("wikiCellCenter cae dentro de su celda", () => {
  const k = wikiCellKey(39.47, -0.3763);
  const c = wikiCellCenter(k);
  assert.equal(wikiCellKey(c.lat, c.lng), k);
});

test("buildGeosearchUrl", () => {
  const u = new URL(buildGeosearchUrl({ lat: 39.47, lng: -0.3763 }));
  assert.equal(u.searchParams.get("ggscoord"), "39.4700|-0.3763");
  assert.equal(u.searchParams.get("origin"), "*");
});

test("wikiLabel", () => {
  assert.equal(wikiLabel("Catedral de Santa María (Valencia)"), "Catedral de Santa María");
  assert.equal(wikiLabel("Lonja de la Seda"), "Lonja de la Seda");
});

const osm = (name: string, lat: number, lng: number): OsmPoi => ({
  osmType: "node",
  osmId: 1,
  name,
  lat,
  lng,
  category: null,
  tags: {},
});

test("matchWikiToOsm", () => {
  const cat = { lat: 39.4759, lng: -0.3753, title: "Catedral de Santa María (Valencia)" };
  assert.equal(matchWikiToOsm(cat, [osm("Catedral de València", 39.4759 + 0.00072, -0.3753)])?.name, "Catedral de València");
  const lonja = { lat: 39.4744, lng: -0.3786, title: "Lonja de la Seda" };
  assert.equal(matchWikiToOsm(lonja, [osm("Llotja de la Seda", 39.4744 + 0.00018, -0.3786)])?.name, "Llotja de la Seda");
  assert.equal(matchWikiToOsm(lonja, [osm("Llotja de la Seda", 39.4744 + 0.0036, -0.3786)]), null);
});

test("wikiMissingCells filtra las celdas ya cacheadas y conserva el orden", () => {
  const cached = new Set(["b"]);
  assert.deepEqual(wikiMissingCells(["a", "b", "c"], (k) => cached.has(k)), ["a", "c"]);
  assert.deepEqual(wikiMissingCells(["b"], (k) => cached.has(k)), []);
});

test("wikiSlug: normaliza el título y añade el QID", () => {
  assert.equal(wikiSlug("Torres de Serranos", "Q1192737"), "torres-de-serranos-wd-q1192737");
  assert.equal(
    wikiSlug("Catedral de Santa María (Valencia)", "Q5"),
    "catedral-de-santa-maria-wd-q5",
  );
  assert.equal(wikiSlug("東京", "Q1490"), "wd-q1490");
});

test("wikiPlaceInputSchema: acepta lo válido y rechaza lo inválido", () => {
  const ok = { pageId: 1, title: "Torres de Serranos", wikidata: "Q1192737", lat: 39.4791, lng: -0.3759 };
  assert.equal(wikiPlaceInputSchema.safeParse(ok).success, true);
  for (const bad of [
    { ...ok, wikidata: "q1" },
    { ...ok, wikidata: "Q0" },
    { ...ok, wikidata: "Q1 " },
    { ...ok, lat: 91 },
    { ...ok, extra: 1 },
    { ...ok, title: "   " },
  ]) {
    assert.equal(wikiPlaceInputSchema.safeParse(bad).success, false);
  }
});
