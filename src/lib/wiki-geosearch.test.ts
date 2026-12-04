import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildGeosearchUrl,
  isNoiseDescription,
  isNoiseTitleWithoutDescription,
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

test("selectWikiHighlights ordena por wikiScore y filtra por bbox", () => {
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

test("isNoiseDescription", () => {
  for (const d of [
    "banco español",
    "parlamento de la Comunidad Valenciana, España",
    "entidad que se encarga del gobierno de la ciudad",
    "órgano legislativo autonómico de Castilla-La Mancha",
    "antigua caja de ahorros y actual fundación española",
    "estadio de fútbol en construcción de Valencia",
    "comisión fallera",
    "fiesta de interés turístico internacional de Toledo",
    "hospital en España",
    "cuadro de El Greco",
  ]) {
    assert.equal(isNoiseDescription(d), true, d);
  }
  for (const d of [
    "templo católico y monumento de Valencia (España)",
    "bien de interés cultural",
    "edificio sede del Ayuntamiento de Toledo",
    "museo de arte de Valencia, España",
    "estadio de fútbol en Valencia, España",
  ]) {
    assert.equal(isNoiseDescription(d), false, d);
  }
});

test("isNoiseTitleWithoutDescription", () => {
  assert.equal(isNoiseTitleWithoutDescription("Radio Valencia"), true);
  assert.equal(isNoiseTitleWithoutDescription("Archivo Municipal de Toledo"), true);
  assert.equal(isNoiseTitleWithoutDescription("Plaza de Zocodover"), false);
  assert.equal(isNoiseTitleWithoutDescription("Patio del Embajador Vich"), false);
});

test("parseWikiGeosearch lee description y langlinks", () => {
  const r = parseWikiGeosearch({
    query: {
      pages: [
        { ...page(1, "Banco X"), description: "  banco español " },
        { ...page(2, "Museo Y"), description: "museo", langlinkscount: 7 },
        { ...page(3, "Lugar Z"), langlinkscount: -1 },
        page(4, "Radio X"),
      ],
    },
  });
  assert.deepEqual(r.map((p) => p.title), ["Museo Y", "Lugar Z"]);
  assert.equal(r[0].description, "museo");
  assert.equal(r[0].langlinks, 7);
  assert.equal(r[1].langlinks, 0);
  assert.equal(r[1].description, null);
});

test("buildGeosearchUrl pide description y langlinkscount", () => {
  const prop = new URL(buildGeosearchUrl({ lat: 39.475, lng: -0.375 })).searchParams.get("prop");
  assert.ok(prop?.includes("description") && prop.includes("langlinkscount"));
});

const loadFixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));

test("Valencia (fixture sintético): top 30 sin ruido y con los monumentos clave", () => {
  const vlc = loadFixture("wiki-geosearch-valencia.json");
  const parsed = parseWikiGeosearch(vlc).map((p) => p.title);
  const top = selectWikiHighlights(parseWikiGeosearch(vlc), [-0.5, 39.38, -0.25, 39.57]).map(
    (p) => p.title,
  );
  assert.equal(top.length, 30);
  for (const t of [
    "Catedral de Santa María (Valencia)",
    "Lonja de la Seda",
    "Torres de Serranos",
    "Torres de Quart",
    "Mercado Central de Valencia",
  ]) {
    assert.ok(top.includes(t), `falta ${t}`);
  }
  assert.ok(top.includes("Estación del Norte (Valencia)"), "falta Estación del Norte");
  for (const t of [
    "CaixaBank",
    "Cortes Valencianas",
    "Ayuntamiento de Valencia",
    "Consejo de la Generalidad Valenciana",
    "Diputación Provincial de Valencia",
    "Universidad de Valencia",
    "Radio Valencia",
    "Falla Na Jordana",
    "Fundación Bancaja",
    "Cámara de Comercio de Valencia",
    "Nou Mestalla",
    "Feria del Libro de Valencia",
  ]) {
    assert.ok(!top.includes(t), `sobra ${t}`);
    assert.ok(!parsed.includes(t), `sobra en parseo ${t}`);
  }
});

test("Toledo (fixture sintético): top 30 sin ruido", () => {
  const tol = loadFixture("wiki-geosearch-toledo.json");
  const top = selectWikiHighlights(parseWikiGeosearch(tol), [-4.2, 39.75, -3.9, 39.95]).map(
    (p) => p.title,
  );
  for (const t of [
    "Catedral de Toledo",
    "Alcázar de Toledo",
    "Sinagoga del Tránsito",
    "Monasterio de San Juan de los Reyes",
    "Santa María la Blanca (Toledo)",
  ]) {
    assert.ok(top.includes(t), `falta ${t}`);
  }
  for (const t of [
    "Cortes de Castilla-La Mancha",
    "Corpus Christi en Toledo",
    "Hospital Nacional de Parapléjicos (Toledo)",
    "Campus de Toledo",
    "Archivo Municipal de Toledo",
    "Archivo Histórico de la Nobleza",
  ]) {
    assert.ok(!top.includes(t), `sobra ${t}`);
  }
});
