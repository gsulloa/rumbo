import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { countWords, formatContentErrors } from "./common.ts";
import { validateContentSet, type ContentFile } from "./content-set.ts";

const ORIGINAL_SEED = [
  "basilica-de-los-desamparados",
  "catedral-de-valencia",
  "iglesia-de-san-nicolas",
  "lonja-de-la-seda",
  "mercado-central",
  "palacio-marques-de-dos-aguas",
  "plaza-de-la-virgen",
  "plaza-del-ayuntamiento",
  "plaza-redonda",
  "puente-de-la-trinidad",
  "torres-de-quart",
  "torres-de-serranos",
];
const CV_BOX = { minLat: 37.8, maxLat: 40.8, minLng: -1.6, maxLng: 0.7 };
const ISSUE_52 = "revisado #52";

const root = fileURLToPath(new URL("../../../content/", import.meta.url));

function readJson(rel: string): ContentFile {
  return { file: `content/${rel}`, data: JSON.parse(readFileSync(`${root}${rel}`, "utf8")) };
}

const placeDirs = readdirSync(`${root}places`, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
  .sort();

const places = placeDirs.map((d) => readJson(`places/${d}/place.json`));
const guides = placeDirs
  .filter((d) => existsSync(`${root}places/${d}/guide.es.json`))
  .map((d) => readJson(`places/${d}/guide.es.json`));
for (const d of placeDirs) {
  if (!existsSync(`${root}places/${d}/stops`)) continue;
  const stopDirs = readdirSync(`${root}places/${d}/stops`, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
  for (const s of stopDirs) guides.push(readJson(`places/${d}/stops/${s}/guide.es.json`));
}
const hasStop = (g: { data: unknown }) => (g.data as { stop?: unknown }).stop !== undefined;
const routes = readdirSync(`${root}routes`)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => readJson(`routes/${f}`));

const result = validateContentSet({ places, guides, routes });

test("el seed valida completo", () => {
  if (!result.ok) assert.fail(formatContentErrors(result.errors));
});

test("seed: lugares con guía", () => {
  assert.ok(places.length >= 10);
  assert.equal(guides.filter((g) => !hasStop(g)).length, places.length);
});

test("seed: entre 80 y 120 lugares", () => {
  assert.ok(places.length >= 80 && places.length <= 120);
});

test("seed: rutas con anidamiento", () => {
  assert.ok(routes.length >= 2);
  assert.ok(
    routes.some((r) => (r.data as { items: { route?: string }[] }).items.some((i) => i.route)),
  );
});

test("seed: lugares dentro de la Comunitat Valenciana", () => {
  assert.ok(result.ok);
  if (!result.ok) return;
  for (const p of result.places) {
    const { lat, lng } = p.location;
    assert.ok(
      lat >= CV_BOX.minLat && lat <= CV_BOX.maxLat && lng >= CV_BOX.minLng && lng <= CV_BOX.maxLng,
      `${p.slug}: fuera de la Comunitat Valenciana (¿lat/lng invertidos?)`,
    );
  }
});

test("seed: centro histórico original dentro de Ciutat Vella y visita ≤ 200 min", () => {
  assert.ok(result.ok);
  if (!result.ok) return;
  const original = result.places.filter((p) => ORIGINAL_SEED.includes(p.slug));
  assert.equal(original.length, ORIGINAL_SEED.length, "faltan lugares del seed original");
  let total = 0;
  for (const p of original) {
    assert.ok(p.location.lat >= 39.465 && p.location.lat <= 39.485, `${p.slug}: lat fuera de rango`);
    assert.ok(p.location.lng >= -0.39 && p.location.lng <= -0.365, `${p.slug}: lng fuera de rango`);
    total += p.estimatedVisitMinutes;
  }
  assert.ok(total <= 200, `suma de visitas ${total} > 200`);
});

test("#52: guías nuevas con el estándar de la issue", () => {
  assert.ok(result.ok);
  if (!result.ok) return;
  for (const g of result.guides) {
    if (!g.metadata.generatedBy.includes(ISSUE_52)) continue;
    const long = countWords(g.script.long);
    assert.ok(long >= 450 && long <= 540, `${g.slug}: script.long tiene ${long} palabras`);
    assert.ok(g.script.short !== undefined, `${g.slug}: falta script.short`);
    const short = countWords(g.script.short ?? "");
    assert.ok(short >= 130 && short <= 170, `${g.slug}: script.short tiene ${short} palabras`);
    assert.ok(g.sources.length >= 2, `${g.slug}: ${g.sources.length} fuentes (mínimo 2)`);
    assert.ok(g.audio === undefined, `${g.slug}: no debe declarar audio`);
    assert.ok(!/\d/.test(g.script.long + (g.script.short ?? "")), `${g.slug}: el script contiene dígitos`);
    assert.ok(
      g.body.includes("## Notas") && g.body.includes("Revisado ("),
      `${g.slug}: el body no tiene ## Notas con «Revisado (»`,
    );
  }
});

test("#53: puntos internos con el estándar de la issue", () => {
  assert.ok(result.ok);
  if (!result.ok) return;
  const stops = result.guides.filter((g) => g.stop);
  for (const g of stops) {
    assert.ok(g.metadata.generatedBy.includes("revisado #53"), `${g.slug}: falta «revisado #53»`);
    const long = countWords(g.script.long);
    assert.ok(long >= 150 && long <= 300, `${g.slug}: script.long tiene ${long} palabras`);
    assert.ok(g.script.short === undefined, `${g.slug}: no debe llevar script.short`);
    assert.deepEqual(g.audio, { long: "audio-long.mp3" }, `${g.slug}: debe declarar solo audio.long`);
    assert.ok(g.sources.length >= 2, `${g.slug}: ${g.sources.length} fuentes (mínimo 2)`);
    assert.ok(!/\d/.test(g.script.long), `${g.slug}: el script contiene dígitos`);
    assert.ok(
      g.body.includes("## Notas") && g.body.includes("Revisado ("),
      `${g.slug}: el body no tiene ## Notas con «Revisado (»`,
    );
  }
  const lonja = stops
    .filter((g) => g.placeSlug === "lonja-de-la-seda")
    .map((g) => g.stop?.order)
    .sort();
  assert.deepEqual(lonja, [1, 2, 3, 4, 5]);
});

test("seed: script.long entre 300 y 550 palabras", () => {
  assert.ok(result.ok);
  if (!result.ok) return;
  for (const g of result.guides) {
    if (g.stop) continue;
    const n = countWords(g.script.long);
    assert.ok(n >= 300 && n <= 550, `${g.slug}: ${n} palabras`);
  }
});

test("seed: sin audio commiteado", () => {
  // Los MP3 generados localmente están en .gitignore: solo importa lo que git versiona.
  const tracked = execFileSync("git", ["ls-files", "--", root], { encoding: "utf8" }).split("\n");
  const bad = tracked.filter((f) => /\.(mp3|wav)$/i.test(f));
  assert.deepEqual(bad, []);
});

test("seed: script sin markdown (apto para TTS)", () => {
  assert.ok(result.ok);
  if (!result.ok) return;
  const md = /(^|\n)\s*(#{1,6}\s|[-*+]\s|\d+\.\s|>\s)|\*\*|__|`|\[[^\]]*\]\([^)]*\)/;
  for (const g of result.guides) {
    for (const text of [g.script.long, g.script.short]) {
      if (text === undefined) continue;
      assert.ok(!md.test(text), `${g.slug}: el script contiene markdown`);
    }
  }
});
