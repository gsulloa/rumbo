import { canonicalJson } from "../../../src/lib/content/guide-content.ts";
import type { GuideContent } from "../../../src/lib/content/guide-content.ts";
import type { PlaceContent } from "../../../src/lib/content/place-content.ts";
import type { RouteContent } from "../../../src/lib/content/route-content.ts";
import { blobPathname } from "./audio.ts";
import type {
  AudioStep,
  DbGuide,
  DbPlace,
  DbRoute,
  DbSnapshot,
  GuideStep,
  GuideValues,
  ImportPlan,
  ItemRef,
  LoadedContent,
  Orphans,
  PlaceStep,
  PlaceValues,
  PlanOptions,
  RouteStep,
  RouteValues,
} from "./types.ts";

export function placeValuesFromContent(p: PlaceContent): PlaceValues {
  return {
    slug: p.slug,
    name: p.name,
    summary: p.summary,
    lat: p.location.lat,
    lng: p.location.lng,
    address: p.address ?? null,
    city: p.city,
    country: p.country,
    categories: p.categories,
    sources: p.sources,
    photos: p.photos ?? [],
    estimatedVisitMinutes: p.estimatedVisitMinutes,
    origin: "curated",
    osmType: p.osm?.type ?? null,
    osmId: p.osm?.id ?? null,
    wikidataId: p.wikidata ?? null,
  };
}

export function guideValuesFromContent(g: GuideContent, hash: string): GuideValues {
  return {
    slug: g.slug,
    placeSlug: g.placeSlug,
    language: g.language,
    title: g.title,
    summary: g.summary,
    body: g.body,
    scriptLong: g.script.long,
    scriptShort: g.script.short ?? null,
    sources: g.sources,
    contentVersion: g.contentVersion,
    contentHash: hash,
    stopPosition: g.stop?.order ?? null,
  };
}

export function routeValuesFromContent(r: RouteContent): RouteValues {
  return {
    slug: r.slug,
    name: r.name,
    description: r.description ?? null,
    items: r.items.map((i): ItemRef => (i.place !== undefined ? { place: i.place } : { route: i.route! })),
  };
}

function differs(a: unknown, b: unknown): boolean {
  if (a !== null && typeof a === "object") return canonicalJson(a) !== canonicalJson(b);
  return a !== b;
}

export function changedFields<N extends object, P extends object>(
  next: N,
  prev: P,
  fields: (keyof N & keyof P & string)[],
): string[] {
  return fields.filter((f) => differs(next[f], prev[f]));
}

const PLACE_FIELDS = [
  "name", "summary", "lat", "lng", "address", "city", "country", "categories",
  "sources", "photos", "estimatedVisitMinutes", "origin", "osmType", "osmId",
  "wikidataId",
] as const satisfies readonly (keyof PlaceValues)[];

export const GUIDE_FIELDS = [
  "title", "summary", "body", "scriptLong", "scriptShort", "sources",
  "contentVersion", "contentHash", "language", "stopPosition",
] as const satisfies readonly (keyof GuideValues)[];

const bySlug = (a: { slug: string }, b: { slug: string }) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);

function osmMessage(v: PlaceValues, other: DbPlace): string {
  return `osm ${v.osmType}/${v.osmId} ya está en el lugar '${other.slug}'`;
}

function wikidataMessage(v: PlaceValues, other: DbPlace): string {
  return `wikidata ${v.wikidataId} ya está en el lugar '${other.slug}'`;
}

function planPlaces(content: LoadedContent, db: DbSnapshot): PlaceStep[] {
  const steps: PlaceStep[] = [];
  for (const p of [...content.places].sort(bySlug)) {
    const values = placeValuesFromContent(p);
    const bySlugRow = db.places.find((x) => x.slug === p.slug);
    const byOsm =
      values.osmId !== null
        ? db.places.find((x) => x.osmType === values.osmType && x.osmId === values.osmId)
        : undefined;
    const byWiki =
      values.wikidataId !== null
        ? db.places.find((x) => x.wikidataId === values.wikidataId)
        : undefined;
    const base = { kind: "place" as const, slug: p.slug, values, error: null, changed: [] as string[] };

    if (bySlugRow) {
      if (byOsm && byOsm.id !== bySlugRow.id) {
        steps.push({ ...base, action: "invalid", existingId: bySlugRow.id, error: osmMessage(values, byOsm) });
        continue;
      }
      if (byWiki && byWiki.id !== bySlugRow.id) {
        steps.push({ ...base, action: "invalid", existingId: bySlugRow.id, error: wikidataMessage(values, byWiki) });
        continue;
      }
      const changed = changedFields(values, bySlugRow, [...PLACE_FIELDS]);
      steps.push({ ...base, action: changed.length === 0 ? "unchanged" : "update", existingId: bySlugRow.id, changed });
    } else if (byOsm && byWiki && byOsm.id !== byWiki.id) {
      const error = `${osmMessage(values, byOsm)}; ${wikidataMessage(values, byWiki)}`;
      steps.push({ ...base, action: "invalid", existingId: null, error });
    } else if (byOsm ?? byWiki) {
      const target = (byOsm ?? byWiki)!;
      if (target.origin !== "curated") {
        const changed = ["slug", ...changedFields(values, target, [...PLACE_FIELDS])];
        steps.push({ ...base, action: "adopt", existingId: target.id, changed });
      } else {
        const error = byOsm ? osmMessage(values, byOsm) : wikidataMessage(values, byWiki!);
        steps.push({ ...base, action: "invalid", existingId: null, error });
      }
    } else {
      steps.push({ ...base, action: "create", existingId: null });
    }
  }
  return steps;
}

function planAudio(
  content: LoadedContent,
  db: DbSnapshot,
  guideSlug: string,
  existing: DbGuide | undefined,
): AudioStep[] {
  const steps: AudioStep[] = [];
  for (const variant of ["long", "short"] as const) {
    const local = content.audio.find((a) => a.guideSlug === guideSlug && a.variant === variant);
    if (!local) continue;
    if (!local.exists || local.sha256 === null) {
      steps.push({ variant, action: "missing", path: local.path, sha256: null, bytes: null, pathname: null });
      continue;
    }
    const current = existing
      ? db.audios.find((a) => a.guideId === existing.id && a.variant === variant)
      : undefined;
    if (current && current.sha256 === local.sha256) {
      steps.push({ variant, action: "reuse", path: local.path, sha256: local.sha256, bytes: local.bytes, pathname: null });
    } else {
      steps.push({
        variant,
        action: "upload",
        path: local.path,
        sha256: local.sha256,
        bytes: local.bytes,
        pathname: blobPathname(guideSlug, variant, local.sha256),
      });
    }
  }
  return steps;
}

function planGuides(
  content: LoadedContent,
  db: DbSnapshot,
  placeSteps: PlaceStep[],
  opts: PlanOptions,
): GuideStep[] {
  const steps: GuideStep[] = [];
  for (const g of [...content.guides].sort(bySlug)) {
    const values = guideValuesFromContent(g, content.guideHashes.get(g.slug) ?? "");
    const existing = db.guides.find((x) => x.slug === g.slug);
    const placeStep = placeSteps.find((s) => s.slug === g.placeSlug);
    const audio = opts.skipAudio ? [] : planAudio(content, db, g.slug, existing);
    const base = {
      kind: "guide" as const,
      slug: g.slug,
      values,
      audio,
      existingId: existing?.id ?? null,
      existingPlaceId: existing?.placeId ?? null,
      changed: [] as string[],
      error: null as string | null,
      forced: false,
    };

    if (placeStep?.action === "invalid") {
      steps.push({ ...base, action: "invalid", error: `el lugar '${g.placeSlug}' es inválido` });
      continue;
    }
    if (!existing) {
      const placeId = placeStep?.existingId ?? null;
      const clash = placeId
        ? db.guides.find(
            (x) =>
              x.placeId === placeId &&
              x.language === g.language &&
              values.stopPosition === null &&
              x.stopPosition === null,
          )
        : undefined;
      if (clash) {
        steps.push({
          ...base,
          action: "invalid",
          error: `el lugar ya tiene una guía '${g.language}': '${clash.slug}'`,
        });
      } else {
        steps.push({ ...base, action: "create" });
      }
      continue;
    }
    const targetPlaceId = placeStep?.existingId ?? null;
    const moveClash = targetPlaceId
      ? db.guides.find(
          (x) =>
            x.id !== existing.id &&
            x.placeId === targetPlaceId &&
            x.language === g.language &&
            values.stopPosition === null &&
            x.stopPosition === null,
        )
      : undefined;
    if (moveClash) {
      steps.push({
        ...base,
        action: "invalid",
        error: `el lugar ya tiene una guía '${g.language}': '${moveClash.slug}'`,
      });
      continue;
    }
    if (values.contentVersion < existing.contentVersion) {
      const note = `contentVersion ${values.contentVersion} < ${existing.contentVersion} en la DB`;
      if (opts.force) {
        const changed = changedFields(values, existing, [...GUIDE_FIELDS]);
        steps.push({ ...base, action: "update", changed, error: note, forced: true });
      } else {
        steps.push({ ...base, action: "stale", error: note });
      }
      continue;
    }
    const changed = changedFields(values, existing, [...GUIDE_FIELDS]);
    if (existing.placeId !== (placeStep?.existingId ?? null)) changed.push("placeSlug");
    steps.push({ ...base, action: changed.length === 0 ? "unchanged" : "update", changed });
  }
  return steps;
}

function planRoutes(content: LoadedContent, db: DbSnapshot, placeSteps: PlaceStep[]): RouteStep[] {
  const routes = [...content.routes].sort(bySlug);
  const hasRouteItems = (r: RouteContent) => r.items.some((i) => i.route !== undefined);
  const ordered = [...routes.filter((r) => !hasRouteItems(r)), ...routes.filter(hasRouteItems)];
  const steps: RouteStep[] = [];
  for (const r of ordered) {
    const values = routeValuesFromContent(r);
    const existing: DbRoute | undefined = db.routes.find((x) => x.slug === r.slug);
    const base = { kind: "route" as const, slug: r.slug, values, existingId: existing?.id ?? null, error: null as string | null };
    const badItem = values.items.find((i) =>
      "place" in i
        ? placeSteps.find((s) => s.slug === i.place)?.action === "invalid"
        : steps.find((s) => s.slug === i.route)?.action === "invalid",
    );
    if (badItem) {
      const ref = "place" in badItem ? `lugar '${badItem.place}'` : `ruta '${badItem.route}'`;
      steps.push({ ...base, action: "invalid", changed: [], error: `el ${ref} es inválido` });
      continue;
    }
    if (!existing) {
      steps.push({ ...base, action: "create", changed: [] });
      continue;
    }
    const changed = changedFields(values, existing, ["name", "description", "items"]);
    steps.push({ ...base, action: changed.length === 0 ? "unchanged" : "update", changed });
  }
  return steps;
}

export function selectOnly(content: LoadedContent, only: string): LoadedContent | null {
  const placeSlugs = new Set<string>();
  const routeSlugs = new Set<string>();
  let found = false;

  if (content.places.some((p) => p.slug === only)) {
    found = true;
    placeSlugs.add(only);
  }
  const guide = content.guides.find((g) => g.slug === only);
  if (guide) {
    found = true;
    placeSlugs.add(guide.placeSlug);
  }
  const route = content.routes.find((r) => r.slug === only);
  if (route) {
    found = true;
    routeSlugs.add(route.slug);
    for (const item of route.items) if (item.route !== undefined) routeSlugs.add(item.route);
    for (const slug of [...routeSlugs]) {
      const r = content.routes.find((x) => x.slug === slug);
      for (const item of r?.items ?? []) if (item.place !== undefined) placeSlugs.add(item.place);
    }
  }
  if (!found) return null;

  // Una guía pedida sola incluye su lugar; un lugar o ruta incluye las guías de sus lugares.
  const guides = content.guides.filter((g) => placeSlugs.has(g.placeSlug));
  const guideSlugs = new Set(guides.map((g) => g.slug));
  return {
    places: content.places.filter((p) => placeSlugs.has(p.slug)),
    guides,
    routes: content.routes.filter((r) => routeSlugs.has(r.slug)),
    guideHashes: new Map([...content.guideHashes].filter(([slug]) => guideSlugs.has(slug))),
    audio: content.audio.filter((a) => guideSlugs.has(a.guideSlug)),
  };
}

export function buildPlan(content: LoadedContent, db: DbSnapshot, opts: PlanOptions): ImportPlan {
  const places = planPlaces(content, db);
  const guides = planGuides(content, db, places, opts);
  const routes = opts.skipRoutes ? [] : planRoutes(content, db, places);

  let orphans: Orphans | null = null;
  if (opts.only === null) {
    const placeSlugs = new Set(content.places.map((p) => p.slug));
    const guideSlugs = new Set(content.guides.map((g) => g.slug));
    const routeSlugs = new Set(content.routes.map((r) => r.slug));
    orphans = {
      places: db.places.filter((p) => p.origin === "curated" && !placeSlugs.has(p.slug)).map((p) => p.slug).sort(),
      guides: db.guides.filter((g) => !guideSlugs.has(g.slug)).map((g) => g.slug).sort(),
      routes: opts.skipRoutes ? [] : db.routes.filter((r) => !routeSlugs.has(r.slug)).map((r) => r.slug).sort(),
    };
  }

  const blocking =
    places.some((s) => s.action === "invalid") ||
    guides.some((s) => s.action === "invalid" || s.action === "stale") ||
    routes.some((s) => s.action === "invalid");
  return { places, guides, routes, orphans, blocking };
}
