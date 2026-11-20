import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { ContentError } from "../../../src/lib/content/common.ts";
import {
  guideFolder,
  validateContentSet,
  type ContentFile,
  type ContentSetInput,
} from "../../../src/lib/content/content-set.ts";
import { contentHash } from "../../../src/lib/content/guide-content.ts";
import type { AudioVariant } from "../../../src/db/schema.ts";
import { sha256File } from "./audio.ts";
import { ImportError } from "./errors.ts";
import type { LoadedContent, LocalAudio } from "./types.ts";

const AUDIO_FILES: Record<AudioVariant, string> = {
  long: "audio-long.mp3",
  short: "audio-short.mp3",
};

type ReadResult = { input: ContentSetInput; errors: ContentError[] };

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function readJson(
  fsPath: string,
  file: string,
  into: ContentFile[],
  errors: ContentError[],
): Promise<void> {
  try {
    into.push({ file, data: JSON.parse(await readFile(fsPath, "utf8")) });
  } catch (err) {
    errors.push({
      file,
      path: "",
      message: `JSON inválido: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
}

async function readDir(dir: string): Promise<ReadResult> {
  if (!(await exists(dir))) {
    throw new ImportError("usage", `No existe la carpeta ${dir}`);
  }
  const base = dir.replace(/\\/g, "/").replace(/\/+$/, "");
  const input: ContentSetInput = { places: [], guides: [], routes: [] };
  const errors: ContentError[] = [];

  const placesDir = join(dir, "places");
  if (await exists(placesDir)) {
    const entries = (await readdir(placesDir, { withFileTypes: true }))
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
    for (const slug of entries) {
      const folder = join(placesDir, slug);
      const rel = `${base}/places/${slug}`;
      const files = (await readdir(folder)).sort();
      if (!files.includes("place.json")) {
        errors.push({ file: rel, path: "", message: "Falta place.json" });
      } else {
        await readJson(join(folder, "place.json"), `${rel}/place.json`, input.places, errors);
      }
      for (const f of files.filter((n) => /^guide\.[a-z]{2}\.json$/.test(n))) {
        await readJson(join(folder, f), `${rel}/${f}`, input.guides, errors);
      }
      const stopsDir = join(folder, "stops");
      if (await exists(stopsDir)) {
        const stops = (await readdir(stopsDir, { withFileTypes: true }))
          .filter((e) => e.isDirectory())
          .map((e) => e.name)
          .sort();
        for (const stop of stops) {
          const stopFiles = (await readdir(join(stopsDir, stop)))
            .filter((n) => /^guide\.[a-z]{2}\.json$/.test(n))
            .sort();
          if (stopFiles.length === 0) {
            errors.push({
              file: `${rel}/stops/${stop}`,
              path: "",
              message: "Falta guide.es.json en el punto interno",
            });
          }
          for (const f of stopFiles) {
            await readJson(
              join(stopsDir, stop, f),
              `${rel}/stops/${stop}/${f}`,
              input.guides,
              errors,
            );
          }
        }
      }
    }
  }

  const routesDir = join(dir, "routes");
  if (await exists(routesDir)) {
    const files = (await readdir(routesDir)).filter((n) => n.endsWith(".json")).sort();
    for (const f of files) {
      await readJson(join(routesDir, f), `${base}/routes/${f}`, input.routes, errors);
    }
  }
  return { input, errors };
}

export async function readContentDir(dir: string): Promise<ContentSetInput> {
  return (await readDir(dir)).input;
}

export async function loadContent(
  dir: string,
  opts: { skipAudio: boolean },
): Promise<{ ok: true; content: LoadedContent } | { ok: false; errors: ContentError[] }> {
  const { input, errors } = await readDir(dir);
  const result = validateContentSet(input);
  const all = [...errors, ...(result.ok ? [] : result.errors)];
  if (all.length > 0 || !result.ok) return { ok: false, errors: all };

  const guideHashes = new Map<string, string>();
  const audio: LocalAudio[] = [];
  for (const g of result.guides) {
    guideHashes.set(g.slug, await contentHash(g));
    if (opts.skipAudio || !g.audio) continue;
    for (const variant of ["long", "short"] as const) {
      if (!g.audio[variant]) continue;
      const path = join(dir, guideFolder(g), AUDIO_FILES[variant]);
      if (await exists(path)) {
        audio.push({
          guideSlug: g.slug,
          variant,
          path,
          exists: true,
          sha256: await sha256File(path),
          bytes: (await stat(path)).size,
        });
      } else {
        audio.push({
          guideSlug: g.slug,
          variant,
          path,
          exists: false,
          sha256: null,
          bytes: null,
        });
      }
    }
  }
  return {
    ok: true,
    content: {
      places: result.places,
      guides: result.guides,
      routes: result.routes,
      guideHashes,
      audio,
    },
  };
}
