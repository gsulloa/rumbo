import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadContent } from "./load.ts";

const SLUG = "plaza-redonda";

/** Copia mínima: solo un lugar con su guía (sin rutas). */
async function tempContent(slug = SLUG): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "rb3-load-"));
  // Sin MP3 ni sidecars: pueden existir localmente (están en .gitignore).
  await cp(join("content", "places", slug), join(dir, "places", slug), {
    recursive: true,
    filter: (src) => !/\.(mp3|wav|tts\.json)$/i.test(src),
  });
  return dir;
}

async function editJson(file: string, fn: (o: Record<string, unknown>) => void) {
  const o = JSON.parse(await readFile(file, "utf8"));
  fn(o);
  await writeFile(file, JSON.stringify(o, null, 2));
}

describe("loadContent", () => {
  it("carga el seed real", async () => {
    const r = await loadContent("content", { skipAudio: false });
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.ok(r.content.places.length >= 12);
    assert.equal(r.content.guides.filter((g) => !g.stop).length, r.content.places.length);
    assert.ok(r.content.guides.filter((g) => g.stop).length >= 5);
    assert.ok(r.content.routes.length >= 2);
    assert.equal(r.content.guideHashes.size, r.content.guides.length);
    // Las 12 guías originales declaran audio.long y audio.short; los 5 puntos de la Lonja solo audio.long (los MP3 no se commitean); las de #52 son solo texto.
    assert.equal(r.content.audio.length, 29);
  });

  it("latitud fuera de rango", async () => {
    const dir = await tempContent();
    try {
      await editJson(join(dir, "places", SLUG, "place.json"), (o) => {
        (o.location as { lat: number }).lat = 95;
      });
      const r = await loadContent(dir, { skipAudio: false });
      assert.equal(r.ok, false);
      if (r.ok) return;
      assert.ok(r.errors.some((e) => e.path === "location.lat"));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("JSON roto", async () => {
    const dir = await tempContent();
    try {
      await writeFile(join(dir, "places", SLUG, "place.json"), "{ nope");
      const r = await loadContent(dir, { skipAudio: false });
      assert.equal(r.ok, false);
      if (r.ok) return;
      assert.ok(r.errors.some((e) => e.message.startsWith("JSON inválido")));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("audio declarado: presente y ausente; skipAudio lo omite", async () => {
    const dir = await tempContent();
    try {
      await editJson(join(dir, "places", SLUG, "guide.es.json"), (o) => {
        o.audio = { long: "audio-long.mp3", short: "audio-short.mp3" };
      });
      await writeFile(join(dir, "places", SLUG, "audio-long.mp3"), Buffer.from([1, 2, 3]));

      const r = await loadContent(dir, { skipAudio: false });
      assert.ok(r.ok);
      if (!r.ok) return;
      const long = r.content.audio.find((a) => a.variant === "long");
      const short = r.content.audio.find((a) => a.variant === "short");
      assert.equal(long?.exists, true);
      assert.match(long?.sha256 ?? "", /^[0-9a-f]{64}$/);
      assert.equal(long?.bytes, 3);
      assert.equal(short?.exists, false);
      assert.equal(short?.sha256, null);

      const skipped = await loadContent(dir, { skipAudio: true });
      assert.ok(skipped.ok);
      if (skipped.ok) assert.equal(skipped.content.audio.length, 0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("audio de un punto interno: se busca en stops/<punto>/", async () => {
    const lonja = "lonja-de-la-seda";
    const stop = "torre-y-capilla";
    const dir = await tempContent(lonja);
    try {
      const folder = join(dir, "places", lonja, "stops", stop);
      await editJson(join(folder, "guide.es.json"), (o) => {
        o.audio = { long: "audio-long.mp3" };
      });
      await writeFile(join(folder, "audio-long.mp3"), Buffer.from([1, 2, 3]));

      const r = await loadContent(dir, { skipAudio: false });
      assert.ok(r.ok);
      if (!r.ok) return;
      const a = r.content.audio.find((x) => x.guideSlug === `${lonja}-${stop}-es`);
      assert.equal(a?.exists, true);
      assert.ok(a?.path.includes(`/stops/${stop}/`));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
