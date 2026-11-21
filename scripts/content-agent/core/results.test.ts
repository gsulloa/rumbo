import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import {
  checkGuideFiles,
  planOutcomes,
  resolveGuideFile,
  resultsFileSchema,
  sanitizeReason,
} from "./results.ts";
import { checkRouteDir } from "./route-dir.ts";
import type { AgentUnit } from "./units.ts";

const unit = (
  n: number,
  kind: "guide" | "stops" | "backfill" = "guide",
  slug = "lugar",
): AgentUnit => ({
  unitId: `u${n}`,
  kind,
  requestId: kind === "backfill" ? null : `00000000-0000-4000-8000-00000000000${n}`,
  placeSlug: slug,
  note: null,
});
const brief = {
  area: { name: "Alicante", center: { lat: 38.345, lng: -0.481 }, bbox: [-0.52, 38.32, -0.44, 38.37] as [number, number, number, number] },
  durationMinutes: 240 as const,
  mode: "walk" as const,
  theme: null,
};
const routeUnit = (n: number): AgentUnit => ({
  unitId: `u${n}`,
  kind: "route",
  requestId: `00000000-0000-4000-8000-00000000000${n}`,
  placeSlug: null,
  note: "Ruta de medio día por el casco antiguo",
  brief,
  startPlaceSlug: null,
});

describe("sanitizeReason", () => {
  it("quita saltos de línea y caracteres de control", () => {
    assert.equal(sanitizeReason("a\nb\u0000c\u001bd"), "a b c d");
  });
  it("recorta a 500 caracteres", () => {
    const out = sanitizeReason("x".repeat(900));
    assert.equal(Array.from(out).length, 500);
    assert.ok(out.endsWith("…"));
  });
  it("usa un texto por defecto si queda vacío", () => {
    assert.equal(sanitizeReason(" \n\t "), "el agente no indicó motivo");
  });
});

describe("resultsFileSchema", () => {
  const ok = { results: [{ unitId: "u1", status: "ready", files: ["a-es.json"] }] };
  it("acepta un resultado válido", () => {
    assert.equal(resultsFileSchema.safeParse(ok).success, true);
  });
  it("rechaza claves extra, status desconocido, rutas y unitId inválido", () => {
    const bad = (r: unknown) => resultsFileSchema.safeParse({ results: [r] }).success;
    assert.equal(bad({ unitId: "u1", status: "ready", files: ["a.json"], extra: 1 }), false);
    assert.equal(bad({ unitId: "u1", status: "done", files: ["a.json"] }), false);
    assert.equal(bad({ unitId: "u1", status: "ready", files: ["../x.json"] }), false);
    assert.equal(bad({ unitId: "u1", status: "ready", files: ["a/b.json"] }), false);
    assert.equal(bad({ unitId: "u1", status: "ready", files: ["X.json"] }), false);
    assert.equal(bad({ unitId: "1", status: "ready", files: ["a.json"] }), false);
  });
});

describe("planOutcomes", () => {
  it("sin resultados, todas fallan con el fallback", () => {
    const { plans } = planOutcomes([unit(1), unit(2)], null, "tiempo agotado");
    assert.ok(plans.every((p) => p.action === "fail" && p.reason === "tiempo agotado"));
  });
  it("unidad sin entrada falla; ready aplica; failed falla con motivo saneado", () => {
    const { plans } = planOutcomes(
      [unit(1), unit(2), unit(3)],
      [
        { unitId: "u1", status: "ready", files: ["a-es.json"] },
        { unitId: "u2", status: "failed", reason: "una\nfuente" },
      ],
      "sin resultado",
    );
    assert.equal(plans[0].action, "apply");
    assert.deepEqual(plans[1], { unit: unit(2), action: "fail", reason: "una fuente" });
    assert.equal(plans[2].action, "fail");
  });
  it("duplicado falla", () => {
    const { plans } = planOutcomes(
      [unit(1)],
      [
        { unitId: "u1", status: "ready", files: ["a.json"] },
        { unitId: "u1", status: "failed", reason: "x" },
      ],
      "fb",
    );
    assert.equal(plans[0].action, "fail");
  });
  it("unitId desconocido va a ignored", () => {
    const { plans, ignored } = planOutcomes(
      [unit(1)],
      [{ unitId: "u9", status: "ready", files: ["a.json"] }],
      "fb",
    );
    assert.deepEqual(ignored, ["u9"]);
    assert.equal(plans[0].action, "fail");
  });
  it("archivo compartido entre unidades falla en ambas", () => {
    const { plans } = planOutcomes(
      [unit(1), unit(2)],
      [
        { unitId: "u1", status: "ready", files: ["a.json"] },
        { unitId: "u2", status: "ready", files: ["a.json"] },
      ],
      "fb",
    );
    assert.ok(plans.every((p) => p.action === "fail"));
  });
});

describe("resolveGuideFile", () => {
  let tmp: string;
  let guides: string;
  before(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "rumbo-results-"));
    guides = path.join(tmp, "guides");
    await mkdir(guides);
    await writeFile(path.join(guides, "ok-es.json"), "{}");
    await writeFile(path.join(tmp, "outside.json"), "{}");
    await symlink(path.join(tmp, "outside.json"), path.join(guides, "link-es.json"));
  });
  after(() => rm(tmp, { recursive: true, force: true }));

  it("acepta un archivo normal", async () => {
    const r = await resolveGuideFile(guides, "ok-es.json");
    assert.equal(r.ok, true);
  });
  it("rechaza un symlink", async () => {
    assert.equal((await resolveGuideFile(guides, "link-es.json")).ok, false);
  });
  it("rechaza nombres con ..", async () => {
    assert.equal((await resolveGuideFile(guides, "../outside.json")).ok, false);
  });
  it("rechaza inexistentes", async () => {
    assert.equal((await resolveGuideFile(guides, "nada-es.json")).ok, false);
  });
  it("rechaza guides/ reemplazado por un symlink", async () => {
    const real = path.join(tmp, "real-guides");
    await mkdir(real);
    await writeFile(path.join(real, "x-es.json"), "{}");
    const link = path.join(tmp, "guides-link");
    await symlink(real, link);
    const r = await resolveGuideFile(link, "x-es.json");
    assert.equal(r.ok, false);
  });
});

describe("checkGuideFiles", () => {
  let tmp: string;
  const words = (n: number) => Array.from({ length: n }, (_, i) => `palabra${"abcdefghij"[i % 10]}`).join(" ");
  const guide = (over: Record<string, unknown> = {}) => ({
    schemaVersion: 1,
    slug: "lugar-es",
    placeSlug: "lugar",
    language: "es",
    title: "Título",
    summary: "Resumen",
    body: `## Fuentes\n${"texto ".repeat(60)}\n\n## Notas\nRevisado (2026-01-01)`,
    script: { long: words(300) },
    contentVersion: 1,
    sources: [
      { title: "A", url: "https://example.org/a", accessedAt: "2026-01-01" },
      { title: "B", url: "https://example.org/b", accessedAt: "2026-01-01" },
    ],
    metadata: { generatedBy: "test", generatedAt: "2026-01-01T00:00:00+00:00" },
    ...over,
  });
  before(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "rumbo-check-"));
    await writeFile(path.join(tmp, "ok.json"), JSON.stringify(guide()));
    await writeFile(path.join(tmp, "otro.json"), JSON.stringify(guide({ placeSlug: "otro" })));
  });
  after(() => rm(tmp, { recursive: true, force: true }));

  it("acepta una guía válida", async () => {
    const r = await checkGuideFiles(unit(1), [path.join(tmp, "ok.json")]);
    assert.deepEqual(r, { ok: true });
  });
  it("rechaza un placeSlug distinto", async () => {
    const r = await checkGuideFiles(unit(1), [path.join(tmp, "otro.json")]);
    assert.equal(r.ok, false);
  });
  it("rechaza 2 archivos para una guía general", async () => {
    const p = path.join(tmp, "ok.json");
    assert.equal((await checkGuideFiles(unit(1), [p, p])).ok, false);
  });
  it("rechaza una guía general en una solicitud stops", async () => {
    const r = await checkGuideFiles(unit(1, "stops"), [path.join(tmp, "ok.json")]);
    assert.equal(r.ok, false);
  });
});

describe("route en results.json y planOutcomes", () => {
  const parse = (r: unknown) => resultsFileSchema.safeParse({ results: [r] }).success;
  it("acepta ready con route y rechaza mezclar route y files", () => {
    assert.equal(parse({ unitId: "u1", status: "ready", route: "alicante-medio-dia" }), true);
    assert.equal(parse({ unitId: "u1", status: "ready", route: "x", files: ["a.json"] }), false);
    assert.equal(parse({ unitId: "u1", status: "ready", route: "../x" }), false);
  });
  it("una unidad route con route aplica; con files falla", () => {
    const ok = planOutcomes([routeUnit(1)], [{ unitId: "u1", status: "ready", route: "r-1" }], "fb");
    const p = ok.plans[0];
    assert.equal(p.action, "apply-route");
    assert.equal(p.action === "apply-route" ? p.routeSlug : null, "r-1");
    const bad = planOutcomes([routeUnit(1)], [{ unitId: "u1", status: "ready", files: ["a.json"] }], "fb");
    assert.equal(bad.plans[0].action, "fail");
  });
  it("una unidad de lugar con route falla", () => {
    const r = planOutcomes([unit(1)], [{ unitId: "u1", status: "ready", route: "r-1" }], "fb");
    assert.equal(r.plans[0].action, "fail");
  });
  it("una unidad route puede fallar con motivo", () => {
    const r = planOutcomes([routeUnit(1)], [{ unitId: "u1", status: "failed", reason: "Zona amplia" }], "fb");
    assert.deepEqual(r.plans[0], { unit: routeUnit(1), action: "fail", reason: "Zona amplia" });
  });
});

describe("checkRouteDir", () => {
  let tmp: string;
  const routeJson = (slug = "mi-ruta") =>
    JSON.stringify({
      schemaVersion: 1,
      slug,
      name: "Mi ruta",
      description: "d",
      items: [{ place: "a" }, { place: "b" }, { place: "c" }, { place: "d" }],
    });
  const mk = async (name: string, files: Record<string, string> = { "route.json": routeJson() }) => {
    const agent = path.join(tmp, name);
    const dir = path.join(agent, "routes", "u1");
    await mkdir(dir, { recursive: true });
    for (const [rel, content] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
      await writeFile(path.join(dir, rel), content);
    }
    return agent;
  };
  before(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "rumbo-routedir-"));
  });
  after(() => rm(tmp, { recursive: true, force: true }));

  it("acepta una carpeta válida y lista los lugares nuevos ordenados", async () => {
    const agent = await mk("ok", {
      "route.json": routeJson(),
      "places/zeta/place.json": "{}",
      "places/zeta/guide.es.json": "{}",
      "places/alfa/place.json": "{}",
      "places/alfa/guide.es.json": "{}",
    });
    const r = await checkRouteDir(agent, "u1", "mi-ruta");
    assert.equal(r.ok, true);
    if (r.ok) assert.deepEqual(r.newPlaceSlugs, ["alfa", "zeta"]);
  });
  it("rechaza un symlink en places/", async () => {
    const agent = await mk("sym");
    await mkdir(path.join(agent, "routes", "u1", "places"));
    await symlink(tmp, path.join(agent, "routes", "u1", "places", "enlace"));
    assert.equal((await checkRouteDir(agent, "u1", "mi-ruta")).ok, false);
  });
  it("rechaza un archivo extra", async () => {
    const agent = await mk("extra", { "route.json": routeJson(), "notes.txt": "x" });
    assert.equal((await checkRouteDir(agent, "u1", "mi-ruta")).ok, false);
  });
  it("rechaza si falta guide.es.json", async () => {
    const agent = await mk("noguide", { "route.json": routeJson(), "places/nuevo/place.json": "{}" });
    assert.equal((await checkRouteDir(agent, "u1", "mi-ruta")).ok, false);
  });
  it("rechaza un slug distinto al del resultado", async () => {
    const agent = await mk("slug");
    const r = await checkRouteDir(agent, "u1", "otra-ruta");
    assert.equal(r.ok, false);
  });
  it("rechaza archivos grandes", async () => {
    const agent = await mk("big", { "route.json": "x".repeat(300 * 1024) });
    assert.equal((await checkRouteDir(agent, "u1", "mi-ruta")).ok, false);
  });
  it("rechaza que la carpeta de la unidad sea un symlink", async () => {
    const agent = path.join(tmp, "dirlink");
    await mkdir(path.join(agent, "routes"), { recursive: true });
    const real = path.join(tmp, "real-route");
    await mkdir(real);
    await writeFile(path.join(real, "route.json"), routeJson());
    await symlink(real, path.join(agent, "routes", "u1"));
    assert.equal((await checkRouteDir(agent, "u1", "mi-ruta")).ok, false);
  });
});
