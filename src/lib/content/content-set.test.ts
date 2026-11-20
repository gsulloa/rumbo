import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  guideFolder,
  stopSlugOf,
  validateContentSet,
  type ContentFile,
} from "./content-set.ts";
import { parseGuideContent } from "./guide-content.ts";

const placeJson = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../../../content/places/lonja-de-la-seda/place.json", import.meta.url)),
    "utf8",
  ),
);
const PLACE = "lonja-de-la-seda";
const placeFile: ContentFile = { file: `content/places/${PLACE}/place.json`, data: placeJson };

function guide(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    slug: `${PLACE}-es`,
    placeSlug: PLACE,
    language: "es",
    title: "Lonja",
    summary: "Resumen.",
    body: "texto ".repeat(60),
    script: { long: "palabra ".repeat(320) },
    contentVersion: 1,
    sources: [{ title: "Wikipedia", url: "https://es.wikipedia.org/wiki/Lonja", accessedAt: "2026-11-20" }],
    metadata: { generatedBy: "test", generatedAt: "2026-11-20T00:00:00Z" },
    ...overrides,
  };
}

function stop(name: string, order: number, overrides: Record<string, unknown> = {}) {
  return guide({
    slug: `${PLACE}-${name}-es`,
    stop: { order },
    script: { long: "palabra ".repeat(150) },
    ...overrides,
  });
}

function run(guides: ContentFile[]) {
  return validateContentSet({ places: [placeFile], guides, routes: [] });
}

const overviewFile: ContentFile = { file: `content/places/${PLACE}/guide.es.json`, data: guide() };
const stopFile = (name: string, data: unknown): ContentFile => ({
  file: `content/places/${PLACE}/stops/${name}/guide.es.json`,
  data,
});

function errorPaths(r: ReturnType<typeof run>): string[] {
  return r.ok ? [] : r.errors.map((e) => e.path);
}

test("punto válido en la ruta correcta pasa", () => {
  assert.equal(run([stopFile("sala", stop("sala", 1))]).ok, true);
});

test("carpeta de punto sin stop falla", () => {
  const r = run([stopFile("sala", guide({ slug: `${PLACE}-sala-es` }))]);
  assert.ok(errorPaths(r).includes("stop"));
});

test("slug de punto mal formado falla", () => {
  const r = run([stopFile("sala", stop("otra", 1))]);
  assert.ok(errorPaths(r).includes("slug"));
});

test("stop en la guía general falla", () => {
  const r = run([{ ...overviewFile, data: guide({ stop: { order: 1 }, script: { long: "palabra ".repeat(320) } }) }]);
  assert.ok(errorPaths(r).includes("stop"));
});

test("orden repetido falla", () => {
  const r = run([stopFile("sala", stop("sala", 1)), stopFile("torre", stop("torre", 1))]);
  assert.ok(errorPaths(r).includes("stop.order"));
});

test("guía general más un punto del mismo lugar e idioma pasan", () => {
  assert.equal(run([overviewFile, stopFile("sala", stop("sala", 1))]).ok, true);
});

test("dos guías generales del mismo lugar siguen chocando", () => {
  const r = run([overviewFile, { file: `content/places/${PLACE}/guide.es.json`, data: guide({ slug: "otra-es" }) }]);
  assert.equal(r.ok, false);
});

test("stopSlugOf y guideFolder", () => {
  const parse = (d: unknown) => {
    const r = parseGuideContent(d);
    assert.ok(r.ok);
    return (r as { ok: true; value: Parameters<typeof stopSlugOf>[0] }).value;
  };
  const s = parse(stop("sala-de-contratacion", 1));
  assert.equal(stopSlugOf(s), "sala-de-contratacion");
  assert.equal(guideFolder(s), `places/${PLACE}/stops/sala-de-contratacion`);
  const o = parse(guide());
  assert.equal(stopSlugOf(o), null);
  assert.equal(guideFolder(o), `places/${PLACE}`);
});
