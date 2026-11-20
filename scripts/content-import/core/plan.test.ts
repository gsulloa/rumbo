import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { buildPlan, guideValuesFromContent, placeValuesFromContent, routeValuesFromContent, selectOnly } from "./plan.ts";
import { writeSyntheticContent } from "../../../src/lib/fixtures/synthetic-content.ts";
import { loadContent } from "./load.ts";
import type { DbSnapshot, LoadedContent, LocalAudio, PlanOptions } from "./types.ts";

const OPTS: PlanOptions = { force: false, skipAudio: false, skipRoutes: false, only: null };
const EMPTY: DbSnapshot = { places: [], guides: [], audios: [], routes: [] };

let seed: LoadedContent;
let dir: string;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "rb3-plan-"));
  await writeSyntheticContent(dir);
  const r = await loadContent(dir, { skipAudio: false });
  assert.ok(r.ok);
  if (r.ok) seed = r.content;
});
after(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Snapshot idéntico al contenido, con ids inventados. */
function snapshotOf(c: LoadedContent): DbSnapshot {
  const places = c.places.map((p, i) => ({ id: `p${i}`, ...placeValuesFromContent(p) }));
  const placeId = (slug: string) => places.find((p) => p.slug === slug)!.id;
  return {
    places,
    guides: c.guides.map((g, i) => {
      const { placeSlug, ...v } = guideValuesFromContent(g, c.guideHashes.get(g.slug)!);
      return { id: `g${i}`, placeId: placeId(placeSlug), ...v };
    }),
    audios: [],
    routes: c.routes.map((r, i) => ({ id: `r${i}`, ...routeValuesFromContent(r) })),
  };
}

function clone(c: LoadedContent, patch: Partial<LoadedContent>): LoadedContent {
  return { ...c, ...patch };
}

describe("buildPlan", () => {
  it("contenido con base vacía: todo create", () => {
    const plan = buildPlan(seed, EMPTY, OPTS);
    assert.equal(plan.places.filter((s) => s.action === "create").length, seed.places.length);
    assert.equal(plan.guides.filter((s) => s.action === "create").length, seed.guides.length);
    assert.equal(plan.routes.filter((s) => s.action === "create").length, seed.routes.length);
    const slugs = plan.routes.map((s) => s.slug);
    assert.ok(slugs.indexOf("ruta-base") < slugs.indexOf("ruta-compuesta"));
    assert.equal(plan.blocking, false);
  });

  it("snapshot idéntico: todo unchanged", () => {
    const plan = buildPlan(seed, snapshotOf(seed), OPTS);
    for (const s of [...plan.places, ...plan.guides, ...plan.routes]) {
      assert.equal(s.action, "unchanged", `${s.kind} ${s.slug}`);
      assert.deepEqual(s.changed, []);
    }
  });

  it("summary distinto: update", () => {
    const db = snapshotOf(seed);
    db.places[0].summary = "otro";
    const plan = buildPlan(seed, db, OPTS);
    const step = plan.places.find((s) => s.slug === db.places[0].slug)!;
    assert.equal(step.action, "update");
    assert.deepEqual(step.changed, ["summary"]);
    assert.equal(step.existingId, db.places[0].id);
  });

  it("osm: adopt si el existente es osm, invalid si es curated", () => {
    const places = seed.places.map((p, i) =>
      i === 0 ? { ...p, osm: { type: "node" as const, id: 123 } } : p,
    );
    const content = clone(seed, { places });
    const slug = places[0].slug;
    const osmRow = {
      ...placeValuesFromContent(places[0]),
      id: "osm-id",
      slug: "x-osm",
      origin: "osm" as const,
    };
    const adopt = buildPlan(content, { ...EMPTY, places: [osmRow] }, OPTS);
    const step = adopt.places.find((s) => s.slug === slug)!;
    assert.equal(step.action, "adopt");
    assert.equal(step.existingId, "osm-id");
    assert.ok(step.changed.includes("slug"));

    const bad = buildPlan(content, { ...EMPTY, places: [{ ...osmRow, origin: "curated" }] }, OPTS);
    assert.equal(bad.places.find((s) => s.slug === slug)!.action, "invalid");
    assert.equal(bad.blocking, true);
  });

  it("wikidata: adopt si el existente es wikipedia, invalid si es curated con otro slug", () => {
    const places = seed.places.map((p, i) => (i === 0 ? { ...p, wikidata: "Q1192737" } : p));
    const content = clone(seed, { places });
    const slug = places[0].slug;
    const wdRow = {
      ...placeValuesFromContent(places[0]),
      id: "wd-id",
      slug: "x-wd-q1192737",
      origin: "wikipedia" as const,
    };
    const adopt = buildPlan(content, { ...EMPTY, places: [wdRow] }, OPTS);
    const step = adopt.places.find((s) => s.slug === slug)!;
    assert.equal(step.action, "adopt");
    assert.equal(step.existingId, "wd-id");
    assert.ok(step.changed.includes("slug"));

    const bad = buildPlan(content, { ...EMPTY, places: [{ ...wdRow, origin: "curated" }] }, OPTS);
    assert.equal(bad.places.find((s) => s.slug === slug)!.action, "invalid");
    assert.equal(bad.blocking, true);
  });

  it("guía stale y --force", () => {
    const db = snapshotOf(seed);
    db.guides[0].contentVersion = 2;
    const stale = buildPlan(seed, db, OPTS);
    const s = stale.guides.find((g) => g.slug === db.guides[0].slug)!;
    assert.equal(s.action, "stale");
    assert.equal(stale.blocking, true);

    const forced = buildPlan(seed, db, { ...OPTS, force: true });
    const f = forced.guides.find((g) => g.slug === db.guides[0].slug)!;
    assert.equal(f.action, "update");
    assert.equal(f.forced, true);
    assert.equal(forced.blocking, false);
  });

  it("guía con body y hash distintos: update", () => {
    const db = snapshotOf(seed);
    db.guides[0].body = "otro";
    db.guides[0].contentHash = "otro";
    const step = buildPlan(seed, db, OPTS).guides.find((g) => g.slug === db.guides[0].slug)!;
    assert.equal(step.action, "update");
    assert.deepEqual(step.changed.sort(), ["body", "contentHash"]);
  });

  it("guía existente movida a un lugar con guía en ese idioma: invalid", () => {
    const db = snapshotOf(seed);
    const [a, b] = seed.guides.filter((g) => !g.stop);
    const guides = seed.guides.map((g) => (g.slug === a.slug ? { ...g, placeSlug: b.placeSlug } : g));
    const plan = buildPlan(clone(seed, { guides }), db, OPTS);
    const step = plan.guides.find((s) => s.slug === a.slug)!;
    assert.equal(step.action, "invalid");
    assert.match(step.error!, new RegExp(b.slug));
    assert.equal(plan.blocking, true);
    // la guía que ya ocupaba el lugar no cambia
    assert.equal(plan.guides.find((s) => s.slug === b.slug)!.action, "unchanged");
  });

  it("audio: reuse, upload, missing y skipAudio", () => {
    const db = snapshotOf(seed);
    const guide = seed.guides[0];
    const sha = "a".repeat(64);
    const other = "b".repeat(64);
    const audio = (variant: "long" | "short", exists: boolean, s: string | null): LocalAudio => ({
      guideSlug: guide.slug, variant, path: `/tmp/${variant}.mp3`, exists, sha256: s, bytes: s ? 10 : null,
    });
    const withAudio = clone(seed, { audio: [audio("long", true, sha), audio("short", false, null)] });

    db.audios = [{ guideId: db.guides[0].id, variant: "long", sha256: sha, url: "u" }];
    let step = buildPlan(withAudio, db, OPTS).guides.find((g) => g.slug === guide.slug)!;
    assert.deepEqual(step.audio.map((a) => a.action), ["reuse", "missing"]);

    db.audios = [{ guideId: db.guides[0].id, variant: "long", sha256: other, url: "u" }];
    step = buildPlan(withAudio, db, OPTS).guides.find((g) => g.slug === guide.slug)!;
    assert.equal(step.audio[0].action, "upload");
    assert.equal(step.audio[0].pathname, `audio/${guide.slug}/long-aaaaaaaa.mp3`);
    assert.equal(step.action, "unchanged");

    step = buildPlan(withAudio, db, { ...OPTS, skipAudio: true }).guides.find((g) => g.slug === guide.slug)!;
    assert.deepEqual(step.audio, []);
  });

  it("ruta con ítems reordenados: update de items", () => {
    const db = snapshotOf(seed);
    const idx = db.routes.findIndex((r) => r.items.length > 1);
    db.routes[idx].items = [...db.routes[idx].items].reverse();
    const step = buildPlan(seed, db, OPTS).routes.find((r) => r.slug === db.routes[idx].slug)!;
    assert.equal(step.action, "update");
    assert.deepEqual(step.changed, ["items"]);
  });

  it("huérfanos: solo curated", () => {
    const db = snapshotOf(seed);
    const base = db.places[0];
    db.places.push({ ...base, id: "x1", slug: "viejo", osmType: null, osmId: null });
    db.places.push({ ...base, id: "x2", slug: "poi", origin: "osm", osmType: "node", osmId: 5 });
    const plan = buildPlan(seed, db, OPTS);
    assert.deepEqual(plan.orphans?.places, ["viejo"]);
    assert.equal(buildPlan(seed, db, { ...OPTS, only: "x" }).orphans, null);
  });

  it("skipRoutes", () => {
    assert.deepEqual(buildPlan(seed, EMPTY, { ...OPTS, skipRoutes: true }).routes, []);
  });
});

describe("buildPlan: puntos internos", () => {
  const LONJA = "lonja-gamma";

  /** Snapshot con solo las guías generales (sin puntos) del seed. */
  function dbWithoutStops(): DbSnapshot {
    const db = snapshotOf(seed);
    db.guides = db.guides.filter((g) => g.stopPosition === null);
    return db;
  }

  it("los puntos internos van en create, sin invalid", () => {
    const plan = buildPlan(seed, dbWithoutStops(), OPTS);
    const stops = plan.guides.filter((s) => s.values.stopPosition !== null);
    assert.equal(stops.length, 2);
    for (const s of stops) assert.equal(s.action, "create", s.slug);
    assert.equal(plan.guides.filter((s) => s.action === "invalid").length, 0);
    assert.equal(plan.blocking, false);
  });

  it("una segunda guía general del mismo lugar e idioma sigue siendo invalid", () => {
    const overview = seed.guides.find((g) => g.placeSlug === LONJA && !g.stop)!;
    const dup = { ...overview, slug: "lonja-duplicada-es" };
    const content = clone(seed, {
      guides: [...seed.guides, dup],
      guideHashes: new Map([...seed.guideHashes, ["lonja-duplicada-es", "x"]]),
    });
    const plan = buildPlan(content, dbWithoutStops(), OPTS);
    assert.equal(plan.guides.find((s) => s.slug === "lonja-duplicada-es")!.action, "invalid");
    assert.equal(plan.blocking, true);
  });
});

describe("selectOnly", () => {
  it("ruta con hijas: lugares y guías", () => {
    const sel = selectOnly(seed, "ruta-compuesta")!;
    assert.equal(sel.routes.length, 2);
    assert.equal(sel.places.length, 3);
    // 3 guías generales + los puntos internos de los lugares elegidos (lonja-gamma).
    const stops = seed.guides.filter((g) => g.stop && sel.places.some((p) => p.slug === g.placeSlug));
    assert.equal(stops.length, 2);
    assert.equal(sel.guides.length, 3 + stops.length);
    assert.equal(sel.guideHashes.size, 3 + stops.length);
  });
  it("slug inexistente", () => {
    assert.equal(selectOnly(seed, "no-existe"), null);
  });
});
