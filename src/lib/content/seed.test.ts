import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { countWords, formatContentErrors } from "./common.ts";
import { validateContentSet, type ContentFile } from "./content-set.ts";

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
  assert.equal(guides.length, places.length);
});

test("seed: rutas con anidamiento", () => {
  assert.ok(routes.length >= 2);
  assert.ok(
    routes.some((r) => (r.data as { items: { route?: string }[] }).items.some((i) => i.route)),
  );
});

test("seed: lugares dentro de Ciutat Vella y visita ≤ 200 min", () => {
  assert.ok(result.ok);
  if (!result.ok) return;
  let total = 0;
  for (const p of result.places) {
    assert.ok(p.location.lat >= 39.465 && p.location.lat <= 39.485, `${p.slug}: lat fuera de rango`);
    assert.ok(p.location.lng >= -0.39 && p.location.lng <= -0.365, `${p.slug}: lng fuera de rango`);
    total += p.estimatedVisitMinutes;
  }
  assert.ok(total <= 200, `suma de visitas ${total} > 200`);
});

test("seed: script.long entre 300 y 550 palabras", () => {
  assert.ok(result.ok);
  if (!result.ok) return;
  for (const g of result.guides) {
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
