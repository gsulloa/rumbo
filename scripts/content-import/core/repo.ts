// Escribe el catálogo común con la credencial de admin; no hay usuario dueño.
// Las rutas importadas quedan como curadas (`user_id` NULL, con slug).
import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  guideAudios,
  guides,
  places,
  routeItems,
  routes,
  type AudioVariant,
} from "../../../src/db/schema.ts";
import type { ScriptDb } from "./db.ts";
import { ImportError } from "./errors.ts";
import type { DbSnapshot, GuideValues, ItemRef, PlaceValues, RouteValues } from "./types.ts";

export type Tx = Parameters<Parameters<ScriptDb["transaction"]>[0]>[0];

export async function loadSnapshot(db: ScriptDb): Promise<DbSnapshot> {
  const placeRows = await db
    .select({
      id: places.id,
      slug: places.slug,
      name: places.name,
      summary: places.summary,
      lat: places.lat,
      lng: places.lng,
      address: places.address,
      city: places.city,
      country: places.country,
      categories: places.categories,
      sources: places.sources,
      photos: places.photos,
      estimatedVisitMinutes: places.estimatedVisitMinutes,
      origin: places.origin,
      osmType: places.osmType,
      osmId: places.osmId,
      wikidataId: places.wikidataId,
    })
    .from(places);

  const guideRows = await db
    .select({
      id: guides.id,
      slug: guides.slug,
      placeId: guides.placeId,
      language: guides.language,
      title: guides.title,
      summary: guides.summary,
      body: guides.body,
      scriptLong: guides.scriptLong,
      scriptShort: guides.scriptShort,
      sources: guides.sources,
      contentVersion: guides.contentVersion,
      contentHash: guides.contentHash,
      stopPosition: guides.stopPosition,
    })
    .from(guides);

  const audioRows = await db
    .select({
      guideId: guideAudios.guideId,
      variant: guideAudios.variant,
      sha256: guideAudios.sha256,
      url: guideAudios.url,
    })
    .from(guideAudios)
    .innerJoin(guides, eq(guideAudios.guideId, guides.id));

  const routeRows = await db
    .select({
      id: routes.id,
      slug: routes.slug,
      name: routes.name,
      description: routes.description,
    })
    .from(routes)
    .where(and(isNull(routes.userId), isNotNull(routes.slug)));

  const child = alias(routes, "child");
  const parent = alias(routes, "parent");
  const itemRows = await db
    .select({
      routeId: routeItems.routeId,
      placeSlug: places.slug,
      childSlug: child.slug,
      hasChild: routeItems.childRouteId,
    })
    .from(routeItems)
    .innerJoin(parent, eq(routeItems.routeId, parent.id))
    .leftJoin(places, eq(routeItems.placeId, places.id))
    .leftJoin(child, eq(routeItems.childRouteId, child.id))
    .where(and(isNull(parent.userId), isNotNull(parent.slug)))
    .orderBy(asc(routeItems.routeId), asc(routeItems.position));

  const itemsByRoute = new Map<string, ItemRef[]>();
  for (const row of itemRows) {
    const ref: ItemRef =
      row.placeSlug !== null
        ? { place: row.placeSlug }
        : { route: row.hasChild !== null ? (row.childSlug ?? "(sin slug)") : "(sin slug)" };
    const list = itemsByRoute.get(row.routeId) ?? [];
    list.push(ref);
    itemsByRoute.set(row.routeId, list);
  }

  return {
    places: placeRows,
    guides: guideRows,
    audios: audioRows,
    routes: routeRows.map((r) => ({
      id: r.id,
      slug: r.slug!,
      name: r.name,
      description: r.description,
      items: itemsByRoute.get(r.id) ?? [],
    })),
  };
}

function placeColumns(v: PlaceValues) {
  return {
    slug: v.slug,
    name: v.name,
    summary: v.summary,
    lat: v.lat,
    lng: v.lng,
    address: v.address,
    city: v.city,
    country: v.country,
    categories: v.categories,
    sources: v.sources,
    photos: v.photos,
    estimatedVisitMinutes: v.estimatedVisitMinutes,
    origin: "curated" as const,
    osmType: v.osmType,
    osmId: v.osmId,
    wikidataId: v.wikidataId,
  };
}

export async function insertPlace(tx: Tx, v: PlaceValues): Promise<string> {
  const [row] = await tx
    .insert(places)
    .values(placeColumns(v))
    .returning({ id: places.id });
  return row.id;
}

export async function updatePlace(
  tx: Tx,
  id: string,
  v: PlaceValues,
  opts: { adopt: boolean },
): Promise<void> {
  const conditions = [eq(places.id, id)];
  if (opts.adopt) conditions.push(inArray(places.origin, ["osm", "wikipedia"]));
  const rows = await tx
    .update(places)
    .set(placeColumns(v))
    .where(and(...conditions))
    .returning({ id: places.id });
  if (rows.length === 0) {
    throw new ImportError("write", `El lugar ${v.slug} cambió durante la importación`);
  }
}

function guideColumns(v: GuideValues) {
  return {
    slug: v.slug,
    language: v.language,
    title: v.title,
    summary: v.summary,
    body: v.body,
    scriptLong: v.scriptLong,
    scriptShort: v.scriptShort,
    sources: v.sources,
    contentVersion: v.contentVersion,
    contentHash: v.contentHash,
    stopPosition: v.stopPosition,
  };
}

export async function insertGuide(
  tx: Tx,
  placeId: string,
  v: GuideValues,
): Promise<string> {
  const [row] = await tx
    .insert(guides)
    .values({ placeId, ...guideColumns(v) })
    .returning({ id: guides.id });
  return row.id;
}

export async function updateGuide(
  tx: Tx,
  id: string,
  placeId: string,
  v: GuideValues,
): Promise<void> {
  const rows = await tx
    .update(guides)
    .set({ placeId, ...guideColumns(v) })
    .where(eq(guides.id, id))
    .returning({ id: guides.id });
  if (rows.length === 0) {
    throw new ImportError("write", `La guía ${v.slug} cambió durante la importación`);
  }
}

export async function upsertGuideAudio(
  tx: Tx,
  guideId: string,
  a: {
    variant: AudioVariant;
    url: string;
    durationSeconds: number;
    bytes: number;
    sha256: string;
    contentVersion: number;
  },
): Promise<void> {
  await tx
    .insert(guideAudios)
    .values({ guideId, ...a })
    .onConflictDoUpdate({
      target: [guideAudios.guideId, guideAudios.variant],
      set: {
        url: a.url,
        durationSeconds: a.durationSeconds,
        bytes: a.bytes,
        sha256: a.sha256,
        contentVersion: a.contentVersion,
      },
    });
}

export async function insertRoute(tx: Tx, v: RouteValues): Promise<string> {
  const [row] = await tx
    .insert(routes)
    .values({ slug: v.slug, name: v.name, description: v.description })
    .returning({ id: routes.id });
  return row.id;
}

export async function updateRoute(tx: Tx, id: string, v: RouteValues): Promise<void> {
  const rows = await tx
    .update(routes)
    .set({ name: v.name, description: v.description })
    .where(and(eq(routes.id, id), isNull(routes.userId)))
    .returning({ id: routes.id });
  if (rows.length === 0) {
    throw new ImportError("write", `La ruta ${v.slug} cambió durante la importación`);
  }
}

export async function replaceRouteItems(
  tx: Tx,
  routeId: string,
  items: { placeId: string | null; childRouteId: string | null }[],
): Promise<void> {
  await tx.delete(routeItems).where(eq(routeItems.routeId, routeId));
  if (items.length === 0) return;
  await tx.insert(routeItems).values(
    items.map((item, position) => ({
      routeId,
      position,
      placeId: item.placeId,
      childRouteId: item.childRouteId,
    })),
  );
}
