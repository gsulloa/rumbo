import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRouteContent } from "./route-content.ts";
import { validateContentSet, type ContentSetInput } from "./content-set.ts";

const source = { title: "Wikipedia", url: "https://es.wikipedia.org/wiki/X", accessedAt: "2026-11-19" };

function validPlace(slug: string, overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    slug,
    name: slug,
    summary: "Resumen.",
    location: { lat: 39.47, lng: -0.37 },
    city: "Valencia",
    country: "ES",
    categories: ["plaza"],
    estimatedVisitMinutes: 10,
    sources: [source],
    ...overrides,
  };
}

function validGuide(placeSlug: string, overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    slug: `${placeSlug}-es`,
    placeSlug,
    language: "es",
    title: placeSlug,
    summary: "Resumen.",
    body: "texto ".repeat(60),
    script: { long: "palabra ".repeat(320) },
    contentVersion: 1,
    sources: [source],
    metadata: { generatedBy: "test", generatedAt: "2026-11-19T00:00:00Z" },
    ...overrides,
  };
}

function validRoute(slug: string, items: unknown[]) {
  return { schemaVersion: 1, slug, name: slug, items };
}

const routeFile = (slug: string, items: unknown[]) => ({
  file: `content/routes/${slug}.json`,
  data: validRoute(slug, items),
});
const placeFile = (slug: string) => ({
  file: `content/places/${slug}/place.json`,
  data: validPlace(slug),
});

function setWith(over: Partial<ContentSetInput>): ContentSetInput {
  return { places: [placeFile("p1"), placeFile("p2")], guides: [], routes: [], ...over };
}

function errorsOf(input: ContentSetInput) {
  const r = validateContentSet(input);
  assert.equal(r.ok, false);
  return r.ok ? [] : r.errors;
}

test("ruta: ítem con place y route", () => {
  const r = parseRouteContent(validRoute("a", [{ place: "x", route: "y" }]));
  assert.ok(!r.ok && r.errors.some((e) => e.path === "items.0"));
});

test("ruta: ítem vacío", () => {
  const r = parseRouteContent(validRoute("a", [{}]));
  assert.ok(!r.ok && r.errors.some((e) => e.path === "items.0"));
});

test("ruta: items vacío", () => {
  const r = parseRouteContent(validRoute("a", []));
  assert.ok(!r.ok && r.errors.some((e) => e.path === "items"));
});

test("conjunto válido", () => {
  const r = validateContentSet(
    setWith({
      guides: [{ file: "content/places/p1/guide.es.json", data: validGuide("p1") }],
      routes: [
        routeFile("a", [{ place: "p1" }, { place: "p2" }]),
        routeFile("b", [{ route: "a" }, { place: "p1" }]),
      ],
    }),
  );
  assert.equal(r.ok, true);
});

test("guía con placeSlug inexistente", () => {
  const errs = errorsOf(
    setWith({ guides: [{ file: "g.json", data: validGuide("nope") }] }),
  );
  assert.ok(errs.some((e) => e.file === "g.json" && e.path === "placeSlug"));
});

test("ítem place inexistente", () => {
  const errs = errorsOf(setWith({ routes: [routeFile("a", [{ place: "p1" }, { place: "zz" }])] }));
  assert.ok(errs.some((e) => e.path === "items.1.place"));
});

test("ítem route inexistente", () => {
  const errs = errorsOf(setWith({ routes: [routeFile("a", [{ route: "zz" }])] }));
  assert.ok(errs.some((e) => e.path === "items.0.route"));
});

test("lugar repetido en la misma ruta", () => {
  const errs = errorsOf(setWith({ routes: [routeFile("a", [{ place: "p1" }, { place: "p1" }])] }));
  assert.ok(errs.some((e) => e.path === "items.1" && /duplicado/i.test(e.message)));
});

test("anidamiento de dos niveles", () => {
  const errs = errorsOf(
    setWith({
      routes: [
        routeFile("a", [{ place: "p1" }, { route: "b" }]),
        routeFile("b", [{ route: "c" }]),
        routeFile("c", [{ place: "p2" }]),
      ],
    }),
  );
  assert.ok(
    errs.some(
      (e) => e.file === "content/routes/a.json" && e.path === "items.1.route" && e.message.includes("un nivel"),
    ),
  );
});

test("ciclo A -> B -> A", () => {
  const errs = errorsOf(
    setWith({ routes: [routeFile("a", [{ route: "b" }]), routeFile("b", [{ route: "a" }])] }),
  );
  assert.ok(
    errs.some(
      (e) =>
        e.message.includes("Ciclo de rutas") &&
        (e.message.includes("a → b → a") || e.message.includes("b → a → b")),
    ),
  );
});

test("autorreferencia", () => {
  const errs = errorsOf(setWith({ routes: [routeFile("a", [{ route: "a" }])] }));
  assert.ok(errs.some((e) => e.message === "Ciclo de rutas: a → a"));
});

test("carpeta distinta del slug", () => {
  const errs = errorsOf({
    places: [{ file: "content/places/otro/place.json", data: validPlace("a") }],
    guides: [],
    routes: [],
  });
  assert.ok(errs.some((e) => e.path === "slug"));
});

test("dos guías para el mismo lugar e idioma", () => {
  const errs = errorsOf(
    setWith({
      guides: [
        { file: "g1.json", data: validGuide("p1") },
        { file: "g2.json", data: validGuide("p1", { slug: "otra-es" }) },
      ],
    }),
  );
  assert.ok(errs.some((e) => e.file === "g2.json" && e.path === "placeSlug"));
});
