// `apply-route`: valida una ruta solicitada (carpeta del agente) y la escribe todo o nada.
import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { SLUG_REGEX, type ContentError } from "../../../src/lib/content/common.ts";
import {
  contentHash,
  parseGuideContent,
  type GuideContent,
} from "../../../src/lib/content/guide-content.ts";
import { parsePlaceContent, type PlaceContent } from "../../../src/lib/content/place-content.ts";
import { parseRouteContent, type RouteContent } from "../../../src/lib/content/route-content.ts";
import {
  ROUTE_MAX_NEW_PLACES,
  ROUTE_MAX_STOPS,
  ROUTE_MIN_STOPS,
  routeGeometryProblems,
  type RouteBrief,
  type RouteStopPoint,
} from "../../../src/lib/route-requests.ts";
import {
  guideValuesFromContent,
  placeValuesFromContent,
  routeValuesFromContent,
} from "../../content-import/core/plan.ts";
import type {
  DbSnapshot,
  GuideValues,
  PlaceValues,
  RouteValues,
} from "../../content-import/core/types.ts";
import { assertOutsideRepo } from "./workdir.ts";

export const MAX_ROUTE_FILE_BYTES = 256 * 1024;

export type RouteDirInput = {
  dir: string;
  route: RouteContent;
  places: { slug: string; place: PlaceContent; guide: GuideContent; guideHash: string }[];
};

type StopInfo = RouteStopPoint & { isNew: boolean; hasGuide: boolean };

export type RoutePlan =
  | {
      ok: true;
      route: RouteValues;
      newPlaces: { slug: string; values: PlaceValues }[];
      newGuides: { slug: string; placeSlug: string; values: GuideValues }[];
      existingPlaceIds: Record<string, string>;
      stops: StopInfo[];
    }
  | { ok: false; errors: string[]; stops: StopInfo[] };

async function readJsonFile<T>(
  abs: string,
  rel: string,
  parse: (data: unknown, file: string) => { ok: true; value: T } | { ok: false; errors: ContentError[] },
  errors: ContentError[],
): Promise<T | null> {
  try {
    const st = await lstat(abs);
    if (!st.isFile()) {
      errors.push({ file: rel, path: "", message: "Archivo inesperado: no es un archivo regular" });
      return null;
    }
    if (st.size > MAX_ROUTE_FILE_BYTES) {
      errors.push({ file: rel, path: "", message: "Archivo demasiado grande (máximo 256 KiB)" });
      return null;
    }
  } catch {
    errors.push({ file: rel, path: "", message: "Falta el archivo" });
    return null;
  }
  let data: unknown;
  try {
    data = JSON.parse(await readFile(abs, "utf8"));
  } catch (err) {
    errors.push({
      file: rel,
      path: "",
      message: `JSON inválido: ${err instanceof Error ? err.message : String(err)}`,
    });
    return null;
  }
  const parsed = parse(data, rel);
  if (!parsed.ok) {
    errors.push(...parsed.errors);
    return null;
  }
  return parsed.value;
}

export async function readRouteDir(
  dir: string,
  repoRoot: string,
): Promise<{ ok: true; input: RouteDirInput } | { ok: false; errors: ContentError[] }> {
  const root = path.resolve(dir);
  assertOutsideRepo(root, repoRoot);
  const errors: ContentError[] = [];
  const unexpected = (rel: string, why = "Archivo inesperado") =>
    errors.push({ file: rel, path: "", message: `${why}: ${rel}` });

  try {
    const st = await lstat(root);
    if (!st.isDirectory()) {
      return { ok: false, errors: [{ file: dir, path: "", message: "No es un directorio (o es un enlace simbólico)" }] };
    }
  } catch {
    return { ok: false, errors: [{ file: dir, path: "", message: "No existe el directorio" }] };
  }

  const top = await readdir(root, { withFileTypes: true });
  for (const e of top) {
    if (e.name === "route.json" && e.isFile()) continue;
    if (e.name === "places" && e.isDirectory()) continue;
    unexpected(e.name);
  }

  const route = await readJsonFile(path.join(root, "route.json"), "route.json", parseRouteContent, errors);

  const places: RouteDirInput["places"] = [];
  if (top.some((e) => e.name === "places" && e.isDirectory())) {
    const placesRoot = path.join(root, "places");
    const folders = await readdir(placesRoot, { withFileTypes: true });
    for (const f of folders) {
      const rel = `places/${f.name}`;
      if (!f.isDirectory() || !SLUG_REGEX.test(f.name)) {
        unexpected(rel);
        continue;
      }
      const inner = await readdir(path.join(placesRoot, f.name), { withFileTypes: true });
      for (const e of inner) {
        if (!(e.isFile() && (e.name === "place.json" || e.name === "guide.es.json"))) {
          unexpected(`${rel}/${e.name}`);
        }
      }
      const place = await readJsonFile(
        path.join(placesRoot, f.name, "place.json"),
        `${rel}/place.json`,
        parsePlaceContent,
        errors,
      );
      const guide = await readJsonFile(
        path.join(placesRoot, f.name, "guide.es.json"),
        `${rel}/guide.es.json`,
        parseGuideContent,
        errors,
      );
      if (place && place.slug !== f.name) {
        errors.push({
          file: `${rel}/place.json`,
          path: "slug",
          message: `El slug '${place.slug}' no coincide con la carpeta '${f.name}'`,
        });
        continue;
      }
      if (place && guide) {
        places.push({ slug: f.name, place, guide, guideHash: await contentHash(guide) });
      }
    }
  }

  if (errors.length > 0 || !route) return { ok: false, errors };
  return { ok: true, input: { dir: root, route, places } };
}

export function planRouteApply(
  input: RouteDirInput,
  db: Pick<DbSnapshot, "places" | "guides" | "routes">,
  brief: RouteBrief,
): RoutePlan {
  const errors: string[] = [];
  const { route } = input;
  const dbPlaces = new Map(db.places.map((p) => [p.slug, p]));
  const newBySlug = new Map(input.places.map((p) => [p.slug, p]));

  // 1. Ítems.
  const items = route.items;
  const placeItems: string[] = [];
  for (const item of items) {
    if (item.place === undefined) {
      errors.push("Una ruta solicitada no puede contener otras rutas");
    } else {
      placeItems.push(item.place);
    }
  }
  if (items.length < ROUTE_MIN_STOPS || items.length > ROUTE_MAX_STOPS) {
    errors.push(
      `La ruta debe tener entre ${ROUTE_MIN_STOPS} y ${ROUTE_MAX_STOPS} paradas (tiene ${items.length})`,
    );
  }
  const seenItems = new Set<string>();
  for (const slug of placeItems) {
    if (seenItems.has(slug)) errors.push(`Parada repetida: '${slug}'`);
    seenItems.add(slug);
  }

  // 2-3. Ruta.
  if (route.description === undefined) errors.push("Falta description");
  if (db.routes.some((r) => r.slug === route.slug)) {
    errors.push(`Ya existe la ruta curada '${route.slug}'`);
  }

  // 4. Lugares nuevos.
  if (input.places.length > ROUTE_MAX_NEW_PLACES) {
    errors.push(`Máximo ${ROUTE_MAX_NEW_PLACES} lugares nuevos por ruta (hay ${input.places.length})`);
  }
  for (const np of input.places) {
    const { slug, place } = np;
    if (dbPlaces.has(slug)) {
      errors.push(
        `El lugar '${slug}' ya existe en el catálogo: no lo incluyas en places/, solo referéncialo en la ruta`,
      );
    }
    if (place.osm) {
      const hit = db.places.find((p) => p.osmType === place.osm!.type && p.osmId === place.osm!.id);
      if (hit) {
        errors.push(
          `El lugar nuevo '${slug}' ya está en el catálogo como '${hit.slug}' (OSM ${place.osm.type}/${place.osm.id})`,
        );
      }
    }
    if (place.wikidata) {
      const hit = db.places.find((p) => p.wikidataId === place.wikidata);
      if (hit) {
        errors.push(
          `El lugar nuevo '${slug}' ya está en el catálogo como '${hit.slug}' (Wikidata ${place.wikidata})`,
        );
      }
    }
    if (!seenItems.has(slug)) errors.push(`Lugar nuevo sin usar en la ruta: '${slug}'`);

    // 5. Guía.
    const guide = np.guide;
    if (guide.placeSlug !== slug) {
      errors.push(`La guía de '${slug}' apunta al lugar '${guide.placeSlug}'`);
    }
    if (guide.stop !== undefined) errors.push(`La guía de '${slug}' debe ser general (sin 'stop')`);
    if (guide.slug !== `${slug}-${guide.language}`) {
      errors.push(`El slug de la guía de '${slug}' debe ser '${slug}-${guide.language}'`);
    }
    if (db.guides.some((g) => g.slug === guide.slug)) {
      errors.push(`Ya existe la guía '${guide.slug}'`);
    }
  }

  // 6-7. Resolución y geometría.
  const stops: StopInfo[] = [];
  const existingPlaceIds: Record<string, string> = {};
  let unresolved = false;
  for (const slug of placeItems) {
    const existing = dbPlaces.get(slug);
    const fresh = newBySlug.get(slug);
    if (existing) {
      existingPlaceIds[slug] = existing.id;
      stops.push({
        slug,
        lat: existing.lat,
        lng: existing.lng,
        isNew: false,
        hasGuide: db.guides.some((g) => g.placeId === existing.id && g.stopPosition === null),
      });
    } else if (fresh) {
      stops.push({
        slug,
        lat: fresh.place.location.lat,
        lng: fresh.place.location.lng,
        isNew: true,
        hasGuide: true,
      });
    } else {
      unresolved = true;
      errors.push(`No existe el lugar '${slug}' en el catálogo ni en places/`);
    }
  }
  if (!unresolved && placeItems.length === items.length) {
    errors.push(...routeGeometryProblems(stops, brief));
  }

  if (errors.length > 0) return { ok: false, errors, stops };
  return {
    ok: true,
    route: routeValuesFromContent(route),
    newPlaces: input.places.map((p) => ({ slug: p.slug, values: placeValuesFromContent(p.place) })),
    newGuides: input.places.map((p) => ({
      slug: p.guide.slug,
      placeSlug: p.slug,
      values: guideValuesFromContent(p.guide, p.guideHash),
    })),
    existingPlaceIds,
    stops,
  };
}
