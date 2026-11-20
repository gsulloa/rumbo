import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { GuideContent } from "../../../src/lib/content/guide-content.ts";
import { guideValuesFromContent } from "../../content-import/core/plan.ts";
import type { DbGuide, DbPlace } from "../../content-import/core/types.ts";
import { planGuideApply, type ApplyInput } from "./apply.ts";

const SOURCES = [
  { title: "Wikipedia", url: "https://es.wikipedia.org/wiki/Lugar", accessedAt: "2026-11-19" },
];

function guide(overrides: Partial<GuideContent> = {}): GuideContent {
  return {
    schemaVersion: 1,
    slug: "lugar-a-es",
    placeSlug: "lugar-a",
    language: "es",
    title: "Lugar A",
    summary: "Resumen.",
    body: "texto ".repeat(60),
    script: { long: "palabra ".repeat(320) },
    contentVersion: 1,
    sources: SOURCES,
    metadata: { generatedBy: "test", generatedAt: "2026-11-19T00:00:00Z" },
    ...overrides,
  };
}

function stop(slug: string, order: number, overrides: Partial<GuideContent> = {}): GuideContent {
  return guide({
    slug,
    stop: { order },
    script: { long: "palabra ".repeat(150) },
    ...overrides,
  });
}

const input = (g: GuideContent, hash = "hash-nuevo"): ApplyInput => ({
  file: `/tmp/${g.slug}.json`,
  guide: g,
  hash,
});

function dbGuide(id: string, g: GuideContent, placeId: string, hash: string): DbGuide {
  const v = guideValuesFromContent(g, hash);
  const { placeSlug: _placeSlug, ...rest } = v;
  void _placeSlug;
  return { id, placeId, ...rest };
}

const places = [
  { id: "p-a", slug: "lugar-a" },
  { id: "p-b", slug: "lugar-b" },
] as DbPlace[];

const overview = guide();
const sala = stop("lugar-a-sala-es", 1);
const db = {
  places,
  guides: [
    dbGuide("g-a", overview, "p-a", "hash-a"),
    dbGuide("g-sala", sala, "p-a", "hash-sala"),
  ],
};

function plan(inputs: ApplyInput[], opts = { force: false }) {
  return planGuideApply(inputs, db, opts);
}

describe("planGuideApply", () => {
  it("crea una guía nueva en otro lugar", () => {
    const { steps, blocking } = plan([
      input(guide({ slug: "lugar-b-es", placeSlug: "lugar-b" })),
    ]);
    assert.equal(steps[0].action, "create");
    assert.equal(steps[0].placeId, "p-b");
    assert.equal(blocking, false);
  });

  it("la misma guía que la DB queda unchanged", () => {
    const { steps } = plan([input(overview, "hash-a")]);
    assert.equal(steps[0].action, "unchanged");
  });

  it("solo el hash distinto (metadata) queda unchanged", () => {
    const { steps } = plan([input(overview, "otro-hash")]);
    assert.equal(steps[0].action, "unchanged");
  });

  it("body distinto: update con cambios ordenados", () => {
    const { steps } = plan([input(guide({ body: "otro ".repeat(60) }))]);
    assert.equal(steps[0].action, "update");
    assert.deepEqual(steps[0].changed, ["body", "contentHash"]);
  });

  it("guion distinto con la misma versión es inválido", () => {
    const { steps, blocking } = plan([
      input(guide({ script: { long: "otra ".repeat(320) } })),
    ]);
    assert.equal(steps[0].action, "invalid");
    assert.match(steps[0].error ?? "", /sube contentVersion a 2/);
    assert.equal(blocking, true);
  });

  it("guion distinto con versión + 1 es update", () => {
    const { steps } = plan([
      input(guide({ script: { long: "otra ".repeat(320) }, contentVersion: 2 })),
    ]);
    assert.equal(steps[0].action, "update");
  });

  it("versión menor es stale; con force es update forzado", () => {
    const dbV2 = {
      places,
      guides: [dbGuide("g-a", guide({ contentVersion: 2 }), "p-a", "hash-a")],
    };
    const stale = planGuideApply([input(guide({ body: "otro ".repeat(60) }))], dbV2, {
      force: false,
    });
    assert.equal(stale.steps[0].action, "stale");
    assert.equal(stale.blocking, true);
    const forced = planGuideApply([input(guide({ body: "otro ".repeat(60) }))], dbV2, {
      force: true,
    });
    assert.equal(forced.steps[0].action, "update");
    assert.equal(forced.steps[0].forced, true);
  });

  it("lugar inexistente es inválido", () => {
    const { steps } = plan([input(guide({ slug: "x-es", placeSlug: "x" }))]);
    assert.equal(steps[0].action, "invalid");
  });

  it("una segunda guía general con otro slug es inválida", () => {
    const { steps } = plan([input(guide({ slug: "lugar-a-otra-es" }))]);
    assert.equal(steps[0].action, "invalid");
    assert.match(steps[0].error ?? "", /debe ser 'lugar-a-es'/);
  });

  it("un punto nuevo con un orden ocupado es inválido", () => {
    const { steps } = plan([input(stop("lugar-a-patio-es", 1))]);
    assert.equal(steps[0].action, "invalid");
    assert.match(steps[0].error ?? "", /Orden 1 repetido/);
  });

  it("dos puntos nuevos con órdenes distintos se crean", () => {
    const { steps, blocking } = plan([
      input(stop("lugar-a-patio-es", 2)),
      input(stop("lugar-a-torre-es", 3)),
    ]);
    assert.deepEqual(steps.map((s) => s.action), ["create", "create"]);
    assert.equal(blocking, false);
  });

  it("el mismo slug dos veces en el lote es inválido", () => {
    const { steps } = plan([
      input(stop("lugar-a-patio-es", 2)),
      input(stop("lugar-a-patio-es", 3)),
    ]);
    assert.equal(steps[1].action, "invalid");
    assert.match(steps[1].error ?? "", /Slug repetido/);
  });

  it("un punto puede reordenarse si el otro del lote libera el orden", () => {
    const { steps } = plan([
      input(stop("lugar-a-sala-es", 2), "h1"),
      input(stop("lugar-a-patio-es", 1), "h2"),
    ]);
    assert.deepEqual(steps.map((s) => s.action), ["update", "create"]);
  });
});
