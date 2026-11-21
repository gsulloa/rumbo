import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { GuideContent } from "../../../src/lib/content/guide-content.ts";
import type { PlaceContent } from "../../../src/lib/content/place-content.ts";
import type { RouteContent } from "../../../src/lib/content/route-content.ts";
import { routeBriefSchema } from "../../../src/lib/route-requests.ts";
import type { DbGuide, DbPlace } from "../../content-import/core/types.ts";
import { planRouteApply, readRouteDir, type RouteDirInput } from "./route-apply.ts";

const brief = routeBriefSchema.parse({
  area: { name: "Alicante", center: { lat: 38.345, lng: -0.481 }, bbox: [-0.52, 38.32, -0.44, 38.37] },
  durationMinutes: 240,
  mode: "walk",
  theme: null,
});

const ALICANTE: [string, number, number][] = [
  ["castillo", 38.3489, -0.4779],
  ["santa-maria", 38.3457, -0.4797],
  ["san-nicolas", 38.3451, -0.4836],
  ["mercado", 38.3486, -0.4889],
  ["explanada", 38.3418, -0.4834],
];

const dbPlaces: DbPlace[] = ALICANTE.map(([slug, lat, lng], i) => ({
  id: `p${i}`,
  slug,
  name: slug,
  summary: null,
  lat,
  lng,
  address: null,
  city: "Alicante",
  country: "ES",
  categories: ["monumento"],
  sources: [],
  photos: [],
  estimatedVisitMinutes: 30,
  origin: "curated",
  osmType: i === 1 ? "node" : null,
  osmId: i === 1 ? 777 : null,
  wikidataId: null,
}));
const dbGuides: DbGuide[] = [
  {
    id: "g0",
    slug: "castillo-es",
    placeId: "p0",
    language: "es",
    title: "t",
    summary: "s",
    body: "b",
    scriptLong: "l",
    scriptShort: null,
    sources: [],
    contentVersion: 1,
    contentHash: "h",
    stopPosition: null,
  },
];
const db = { places: dbPlaces, guides: dbGuides, routes: [] as { id: string; slug: string; name: string; description: string | null; items: [] }[] };

const route = (slugs: string[], extra: Partial<RouteContent> = {}): RouteContent => ({
  schemaVersion: 1,
  slug: "alicante-medio-dia",
  name: "Alicante medio día",
  description: "Recorrido a pie por el casco antiguo.",
  items: slugs.map((place) => ({ place })),
  ...extra,
});

const source = { title: "Wikipedia", url: "https://es.wikipedia.org/wiki/X", accessedAt: "2026-01-01" };
const newPlace = (slug: string, lat: number, lng: number, extra: Partial<PlaceContent> = {}) => ({
  slug,
  place: {
    schemaVersion: 1,
    slug,
    name: slug,
    summary: "Resumen",
    location: { lat, lng },
    city: "Alicante",
    country: "ES",
    categories: ["monumento"],
    estimatedVisitMinutes: 20,
    sources: [source, source],
    ...extra,
  } as PlaceContent,
  guide: {
    schemaVersion: 1,
    slug: `${slug}-es`,
    placeSlug: slug,
    language: "es",
    title: "T",
    summary: "S",
    body: "x".repeat(200),
    script: { long: "palabra ".repeat(300).trim() },
    contentVersion: 1,
    sources: [source],
    metadata: { generatedBy: "test", generatedAt: "2026-01-01T00:00:00Z" },
  } as GuideContent,
  guideHash: "hash",
});

const input = (r: RouteContent, places: RouteDirInput["places"] = []): RouteDirInput => ({
  dir: "/x",
  route: r,
  places,
});
const five = ALICANTE.map((a) => a[0]);

function errorsOf(plan: ReturnType<typeof planRouteApply>): string[] {
  assert.equal(plan.ok, false);
  return plan.ok ? [] : plan.errors;
}

describe("planRouteApply", () => {
  it("acepta una ruta de 5 paradas existentes", () => {
    const plan = planRouteApply(input(route(five)), db, brief);
    assert.equal(plan.ok, true);
    if (plan.ok) {
      assert.equal(plan.stops.length, 5);
      assert.equal(plan.stops[0].hasGuide, true);
      assert.equal(plan.stops[1].hasGuide, false);
      assert.equal(plan.route.items.length, 5);
    }
  });

  it("rechaza menos de 4 paradas", () => {
    const e = errorsOf(planRouteApply(input(route(five.slice(0, 3))), db, brief));
    assert.ok(e.some((m) => m.includes("entre 4 y 12 paradas (tiene 3)")));
  });

  it("rechaza ítems {route}", () => {
    const r = route(five, { items: [...five.map((place) => ({ place })), { route: "otra" }] });
    const e = errorsOf(planRouteApply(input(r), db, brief));
    assert.ok(e.some((m) => m.includes("otras rutas")));
  });

  it("rechaza lugar nuevo con slug existente", () => {
    const np = newPlace("castillo", 38.349, -0.478);
    const e = errorsOf(planRouteApply(input(route(five), [np]), db, brief));
    assert.ok(e.some((m) => m.includes("'castillo' ya existe en el catálogo")));
  });

  it("rechaza lugar nuevo con osm de uno existente y cita el slug", () => {
    const np = newPlace("otro", 38.346, -0.48, { osm: { type: "node", id: 777 } });
    const e = errorsOf(planRouteApply(input(route([...five.slice(0, 4), "otro"]), [np]), db, brief));
    assert.ok(e.some((m) => m.includes("'santa-maria'") && m.includes("node/777")));
  });

  it("rechaza lugar nuevo sin usar", () => {
    const np = newPlace("otro", 38.346, -0.48);
    const e = errorsOf(planRouteApply(input(route(five), [np]), db, brief));
    assert.ok(e.some((m) => m.includes("Lugar nuevo sin usar en la ruta: 'otro'")));
  });

  it("rechaza guía con slug incorrecto", () => {
    const np = newPlace("otro", 38.346, -0.48);
    np.guide.slug = "otro-guia";
    const e = errorsOf(planRouteApply(input(route([...five.slice(0, 4), "otro"]), [np]), db, brief));
    assert.ok(e.some((m) => m.includes("debe ser 'otro-es'")));
  });

  it("rechaza parada desconocida", () => {
    const e = errorsOf(planRouteApply(input(route([...five.slice(0, 4), "fantasma"])), db, brief));
    assert.ok(e.some((m) => m.includes("No existe el lugar 'fantasma'")));
  });

  it("rechaza slug de ruta existente", () => {
    const withRoute = { ...db, routes: [{ id: "r", slug: "alicante-medio-dia", name: "x", description: null, items: [] as [] }] };
    const e = errorsOf(planRouteApply(input(route(five)), withRoute, brief));
    assert.ok(e.some((m) => m.includes("Ya existe la ruta curada 'alicante-medio-dia'")));
  });

  it("rechaza parada nueva en Valencia (fuera de zona)", () => {
    const np = newPlace("valencia-lonja", 39.47, -0.37);
    const e = errorsOf(planRouteApply(input(route([...five.slice(0, 4), "valencia-lonja"]), [np]), db, brief));
    assert.ok(e.some((m) => m.includes("fuera de la zona")));
  });

  it("rechaza más de 5 lugares nuevos", () => {
    const nps = Array.from({ length: 6 }, (_, i) => newPlace(`nuevo-${i}`, 38.345 + i * 0.0005, -0.481));
    const r = route(nps.map((n) => n.slug));
    const e = errorsOf(planRouteApply(input(r, nps), db, brief));
    assert.ok(e.some((m) => m.includes("Máximo 5 lugares nuevos")));
  });

  it("acepta un lugar nuevo válido con su guía", () => {
    const np = newPlace("otro", 38.346, -0.48);
    const plan = planRouteApply(input(route([...five.slice(0, 4), "otro"]), [np]), db, brief);
    assert.equal(plan.ok, true);
    if (plan.ok) {
      assert.equal(plan.newPlaces.length, 1);
      assert.equal(plan.newGuides[0].placeSlug, "otro");
      assert.equal(plan.stops[4].isNew, true);
    }
  });
});

describe("readRouteDir", () => {
  async function withDir(fn: (dir: string) => Promise<void>) {
    const dir = await mkdtemp(path.join(os.tmpdir(), "route-apply-"));
    try {
      await fn(dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  const repoRoot = "/nonexistent-repo-root";
  const routeJson = JSON.stringify(route(five));

  it("lee una carpeta válida solo con route.json", async () => {
    await withDir(async (dir) => {
      await writeFile(path.join(dir, "route.json"), routeJson);
      const r = await readRouteDir(dir, repoRoot);
      assert.equal(r.ok, true);
    });
  });

  it("rechaza un archivo extra", async () => {
    await withDir(async (dir) => {
      await writeFile(path.join(dir, "route.json"), routeJson);
      await writeFile(path.join(dir, "notes.txt"), "x");
      const r = await readRouteDir(dir, repoRoot);
      assert.equal(r.ok, false);
    });
  });

  it("rechaza un symlink", async () => {
    await withDir(async (dir) => {
      await writeFile(path.join(dir, "route.json"), routeJson);
      await mkdir(path.join(dir, "places"));
      await symlink("/etc", path.join(dir, "places", "enlace"));
      const r = await readRouteDir(dir, repoRoot);
      assert.equal(r.ok, false);
    });
  });
});
