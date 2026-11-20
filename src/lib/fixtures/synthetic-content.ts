// Contenido sintético SOLO para tests (#69). Sin textos reales: el contenido vive en la DB.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export const SYNTHETIC_ACCESSED_AT = "2026-01-01";

const words = (n: number) => Array(n).fill("palabra").join(" ");
const source = (slug: string) => ({
  title: "Fuente sintética",
  url: `https://example.org/${slug}`,
  accessedAt: SYNTHETIC_ACCESSED_AT,
});
const metadata = { generatedBy: "test", generatedAt: "2026-01-01T00:00:00Z" };

const PLACE_ORDER = ["lonja-gamma", "mirador-delta", "plaza-alfa", "torre-beta"];

export function syntheticPlace(
  slug: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const found = PLACE_ORDER.indexOf(slug);
  const i = found === -1 ? PLACE_ORDER.length : found;
  return {
    schemaVersion: 1,
    slug,
    name: `Lugar ${slug}`,
    summary: "Resumen sintético.",
    location: { lat: 40.1 + i / 100, lng: -3.1 - i / 100 },
    city: "Ciudad Prueba",
    country: "ES",
    categories: ["monumento"],
    estimatedVisitMinutes: 30,
    sources: [source(slug)],
    ...overrides,
  };
}

export function syntheticGuide(
  placeSlug: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schemaVersion: 1,
    slug: `${placeSlug}-es`,
    placeSlug,
    language: "es",
    title: `Guía ${placeSlug}`,
    summary: "Resumen sintético.",
    body: "texto ".repeat(60),
    script: { long: words(320) },
    contentVersion: 1,
    sources: [source(placeSlug)],
    metadata,
    ...overrides,
  };
}

export function syntheticStop(
  placeSlug: string,
  stop: string,
  order: number,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return syntheticGuide(placeSlug, {
    slug: `${placeSlug}-${stop}-es`,
    stop: { order },
    title: `Punto ${stop}`,
    script: { long: words(150) },
    ...overrides,
  });
}

export function syntheticRoute(
  slug: string,
  items: Array<{ place: string } | { route: string }>,
): Record<string, unknown> {
  return { schemaVersion: 1, slug, name: `Ruta ${slug}`, items };
}

/** Conjunto fijo: 4 lugares, 3 guías generales, 2 puntos, 2 rutas, 3 audios declarados. */
export const SYNTHETIC_FILES: Array<{ path: string; data: Record<string, unknown> }> = [
  {
    path: "places/lonja-gamma/place.json",
    data: syntheticPlace("lonja-gamma", { categories: ["edificio-historico"] }),
  },
  { path: "places/lonja-gamma/guide.es.json", data: syntheticGuide("lonja-gamma") },
  {
    path: "places/lonja-gamma/stops/patio-dos/guide.es.json",
    data: syntheticStop("lonja-gamma", "patio-dos", 2),
  },
  {
    path: "places/lonja-gamma/stops/sala-uno/guide.es.json",
    data: syntheticStop("lonja-gamma", "sala-uno", 1, { audio: { long: "audio-long.mp3" } }),
  },
  {
    path: "places/mirador-delta/place.json",
    data: syntheticPlace("mirador-delta", { categories: ["mirador"] }),
  },
  {
    path: "places/plaza-alfa/place.json",
    data: syntheticPlace("plaza-alfa", { categories: ["plaza"] }),
  },
  {
    path: "places/plaza-alfa/guide.es.json",
    data: syntheticGuide("plaza-alfa", {
      script: { long: words(320), short: words(100) },
      audio: { long: "audio-long.mp3", short: "audio-short.mp3" },
    }),
  },
  {
    path: "places/torre-beta/place.json",
    data: syntheticPlace("torre-beta", { categories: ["puerta-muralla"] }),
  },
  { path: "places/torre-beta/guide.es.json", data: syntheticGuide("torre-beta") },
  {
    path: "routes/ruta-base.json",
    data: syntheticRoute("ruta-base", [{ place: "plaza-alfa" }, { place: "lonja-gamma" }]),
  },
  {
    path: "routes/ruta-compuesta.json",
    data: syntheticRoute("ruta-compuesta", [{ route: "ruta-base" }, { place: "torre-beta" }]),
  },
];

export async function writeSyntheticContent(dir: string): Promise<void> {
  for (const f of SYNTHETIC_FILES) {
    const file = join(dir, f.path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(f.data, null, 2));
  }
}
