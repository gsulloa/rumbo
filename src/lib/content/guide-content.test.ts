import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canonicalJson,
  contentHash,
  parseGuideContent,
  type GuideContent,
} from "./guide-content.ts";

function validGuide(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    slug: "catedral-es",
    placeSlug: "catedral",
    language: "es",
    title: "Catedral",
    summary: "Resumen.",
    body: "texto ".repeat(60),
    script: { long: "palabra ".repeat(320) },
    contentVersion: 1,
    sources: [
      { title: "Wikipedia", url: "https://es.wikipedia.org/wiki/Catedral", accessedAt: "2026-11-19" },
    ],
    metadata: { generatedBy: "test", generatedAt: "2026-11-19T00:00:00Z" },
    ...overrides,
  };
}

function parsed(data: unknown): GuideContent {
  const r = parseGuideContent(data);
  assert.equal(r.ok, true);
  return (r as { ok: true; value: GuideContent }).value;
}

function paths(data: unknown): string[] {
  const r = parseGuideContent(data);
  return r.ok ? [] : r.errors.map((e) => e.path);
}

test("guía válida pasa", () => {
  assert.equal(parseGuideContent(validGuide()).ok, true);
});

test("audio con nombre no permitido", () => {
  assert.ok(paths(validGuide({ audio: { long: "otro.mp3" } })).includes("audio.long"));
});

test("script.long demasiado corto", () => {
  assert.ok(paths(validGuide({ script: { long: "palabra ".repeat(50) } })).includes("script.long"));
});

test("idioma no soportado", () => {
  assert.ok(paths(validGuide({ language: "en" })).includes("language"));
});

test("contentHash: 64 hex", async () => {
  assert.match(await contentHash(parsed(validGuide())), /^[0-9a-f]{64}$/);
});

test("contentHash: estable al reordenar claves", async () => {
  const a = parsed(validGuide());
  const b = parsed({
    metadata: { generatedAt: "2026-11-19T00:00:00Z", generatedBy: "test" },
    sources: a.sources,
    contentVersion: 1,
    script: { long: a.script.long },
    body: a.body,
    summary: a.summary,
    title: a.title,
    language: "es",
    placeSlug: "catedral",
    slug: "catedral-es",
    schemaVersion: 1,
  });
  assert.equal(await contentHash(a), await contentHash(b));
});

test("contentHash: ignora audio", async () => {
  const a = parsed(validGuide());
  const b = parsed(validGuide({ audio: { long: "audio-long.mp3" } }));
  assert.equal(await contentHash(a), await contentHash(b));
});

test("contentHash: cambia si cambia el guion", async () => {
  const a = parsed(validGuide());
  const b = parsed(validGuide({ script: { long: "otra ".repeat(320) } }));
  assert.notEqual(await contentHash(a), await contentHash(b));
});

test("canonicalJson ordena claves recursivamente", () => {
  assert.equal(
    canonicalJson({ b: 1, a: { d: 2, c: [3, { f: 1, e: 2 }] } }),
    '{"a":{"c":[3,{"e":2,"f":1}],"d":2},"b":1}',
  );
});

function validStop(overrides: Record<string, unknown> = {}) {
  return validGuide({
    slug: "catedral-sala-es",
    stop: { order: 1 },
    script: { long: "palabra ".repeat(150) },
    ...overrides,
  });
}

test("#53: punto interno con 150 palabras es válido", () => {
  assert.equal(parseGuideContent(validStop()).ok, true);
});

test("#53: punto interno con 100 palabras falla en script.long", () => {
  assert.ok(paths(validStop({ script: { long: "palabra ".repeat(100) } })).includes("script.long"));
});

test("#53: punto interno con script.short falla", () => {
  assert.ok(
    paths(
      validStop({ script: { long: "palabra ".repeat(150), short: "palabra ".repeat(100) } }),
    ).includes("script.short"),
  );
});

test("#53: punto interno con audio.short falla", () => {
  assert.ok(paths(validStop({ audio: { short: "audio-short.mp3" } })).includes("audio.short"));
});

test("#53: guía general con 200 palabras sigue fallando con el mensaje de siempre", () => {
  const r = parseGuideContent(validGuide({ script: { long: "palabra ".repeat(200) } }));
  assert.equal(r.ok, false);
  const msgs = r.ok ? [] : r.errors.map((e) => e.message);
  assert.ok(msgs.includes("script.long debe tener entre 250 y 700 palabras (objetivo 300–550)"));
});
