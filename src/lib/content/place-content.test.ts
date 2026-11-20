import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePlaceContent } from "./place-content.ts";

function validPlace(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    slug: "catedral",
    name: "Catedral",
    summary: "Una catedral.",
    location: { lat: 39.475611, lng: -0.375139 },
    city: "Valencia",
    country: "ES",
    categories: ["iglesia"],
    estimatedVisitMinutes: 30,
    sources: [
      { title: "Wikipedia", url: "https://es.wikipedia.org/wiki/Catedral", accessedAt: "2026-11-19" },
    ],
    ...overrides,
  };
}

function paths(data: unknown): string[] {
  const r = parsePlaceContent(data);
  return r.ok ? [] : r.errors.map((e) => e.path);
}

test("lugar válido pasa", () => {
  assert.equal(parsePlaceContent(validPlace()).ok, true);
});

test("lat fuera de rango", () => {
  assert.ok(paths(validPlace({ location: { lat: 95, lng: 1 } })).includes("location.lat"));
});

test("coordenadas 0,0", () => {
  assert.ok(paths(validPlace({ location: { lat: 0, lng: 0 } })).includes("location"));
});

test("slug inválido", () => {
  assert.ok(paths(validPlace({ slug: "Catedral" })).includes("slug"));
});

test("sin fuentes", () => {
  assert.ok(paths(validPlace({ sources: [] })).includes("sources"));
});

test("categoría desconocida", () => {
  assert.ok(paths(validPlace({ categories: ["castillo"] })).includes("categories.0"));
});

test("clave extra", () => {
  const r = parsePlaceContent(validPlace({ foo: 1 }));
  assert.equal(r.ok, false);
});

test("país en minúsculas", () => {
  assert.ok(paths(validPlace({ country: "es" })).includes("country"));
});

test("wikidata válido e inválido", () => {
  assert.equal(parsePlaceContent(validPlace({ wikidata: "Q1192737" })).ok, true);
  assert.ok(paths(validPlace({ wikidata: "q1192737" })).includes("wikidata"));
});

test("osm válido", () => {
  assert.equal(parsePlaceContent(validPlace({ osm: { type: "node", id: 123 } })).ok, true);
});
