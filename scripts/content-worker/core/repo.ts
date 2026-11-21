// El worker opera sobre el catálogo común y la cola global de solicitudes con la credencial de admin;
// el usuario de una solicitud solo indica quién la pidió (no se usa para filtrar ni autorizar).
import { and, asc, between, eq, inArray, isNull, notExists, or, sql, type SQL } from "drizzle-orm";
import {
  type AudioVariant,
  contentRequests,
  guideAudios,
  guides,
  places,
  routes,
} from "../../../src/db/schema.ts";
import type { GuideContent } from "../../../src/lib/content/guide-content.ts";
import { parseRouteBrief } from "../../../src/lib/route-requests.ts";
import type { ScriptDb } from "../../content-import/core/db.ts";
import type { Tx } from "../../content-import/core/repo.ts";
import type {
  CatalogPlace,
  CatalogRoute,
  CatalogView,
  GuideAudioRow,
  QueuePlace,
  QueueRequest,
  RequestKind,
  RequestStatus,
} from "./types.ts";

export const STALE_CLAIM_HOURS = 6;

const staleBefore = () => sql`now() - make_interval(hours => ${STALE_CLAIM_HOURS})`;

const placeColumns = {
  slug: places.slug,
  name: places.name,
  city: places.city,
  country: places.country,
  lat: places.lat,
  lng: places.lng,
  origin: places.origin,
  categories: places.categories,
  wikidataId: places.wikidataId,
  osmType: places.osmType,
  osmId: places.osmId,
};

type PlaceRow = {
  slug: string;
  name: string;
  city: string | null;
  country: string | null;
  lat: number;
  lng: number;
  origin: "curated" | "osm" | "wikipedia";
  categories: string[];
  wikidataId: string | null;
  osmType: "node" | "way" | "relation" | null;
  osmId: number | null;
};

function toQueuePlace(r: PlaceRow): QueuePlace {
  return {
    slug: r.slug,
    name: r.name,
    city: r.city,
    country: r.country,
    lat: r.lat,
    lng: r.lng,
    origin: r.origin,
    categories: r.categories,
    wikidataId: r.wikidataId,
    osm: r.osmType !== null && r.osmId !== null ? { type: r.osmType, id: r.osmId } : null,
  };
}

const requestSelect = {
  id: contentRequests.id,
  kind: contentRequests.kind,
  status: contentRequests.status,
  note: contentRequests.note,
  createdAt: contentRequests.createdAt,
  claimedAt: contentRequests.claimedAt,
  guideId: contentRequests.guideId,
  routeBrief: contentRequests.routeBrief,
  place: placeColumns,
  guideSlug: guides.slug,
  guideTitle: guides.title,
  guideStopPosition: guides.stopPosition,
  guideContentVersion: guides.contentVersion,
};

type RequestRow = {
  id: string;
  kind: RequestKind;
  status: RequestStatus;
  note: string | null;
  createdAt: Date;
  claimedAt: Date | null;
  guideId: string | null;
  routeBrief: unknown;
  place: PlaceRow | null;
  guideSlug: string | null;
  guideTitle: string | null;
  guideStopPosition: number | null;
  guideContentVersion: number | null;
};

function toQueueRequest(r: RequestRow): QueueRequest & { guideId: string | null } {
  return {
    id: r.id,
    kind: r.kind,
    status: r.status,
    note: r.note,
    createdAt: r.createdAt.toISOString(),
    claimedAt: r.claimedAt ? r.claimedAt.toISOString() : null,
    place: r.place?.slug ? toQueuePlace(r.place) : null,
    brief: r.kind === "route" ? parseRouteBrief(r.routeBrief) : null,
    guide:
      r.guideSlug !== null
        ? {
            slug: r.guideSlug,
            title: r.guideTitle ?? "",
            stopPosition: r.guideStopPosition,
            contentVersion: r.guideContentVersion ?? 1,
          }
        : null,
    guideId: r.guideId,
  };
}

/** Pendientes, más las `in_progress` colgadas (reclamadas hace más de 6 horas). */
export async function listOpenRequests(
  db: ScriptDb,
  opts: { limit: number; kinds?: RequestKind[] },
): Promise<(QueueRequest & { guideId: string | null })[]> {
  const conditions: (SQL | undefined)[] = [
    or(
      eq(contentRequests.status, "pending"),
      and(eq(contentRequests.status, "in_progress"), sql`${contentRequests.claimedAt} < ${staleBefore()}`),
    ),
  ];
  if (opts.kinds && opts.kinds.length > 0) {
    conditions.push(inArray(contentRequests.kind, opts.kinds));
  }
  const rows = await db
    .select(requestSelect)
    .from(contentRequests)
    .leftJoin(places, eq(places.id, contentRequests.placeId))
    .leftJoin(guides, eq(guides.id, contentRequests.guideId))
    .where(and(...conditions))
    .orderBy(asc(contentRequests.createdAt), asc(contentRequests.id))
    .limit(opts.limit);
  return rows.map((r) => toQueueRequest(r as RequestRow));
}

/** Lugares `curated`/`wikipedia` sin guía general y sin solicitud `guide` abierta. */
export async function listPlacesWithoutGuide(
  db: ScriptDb,
  opts: { limit: number },
): Promise<QueuePlace[]> {
  const rows = await db
    .select(placeColumns)
    .from(places)
    .where(
      and(
        inArray(places.origin, ["curated", "wikipedia"]),
        notExists(
          db
            .select({ one: sql`1` })
            .from(guides)
            .where(
              and(eq(guides.placeId, places.id), isNull(guides.stopPosition)),
            ),
        ),
        notExists(
          db
            .select({ one: sql`1` })
            .from(contentRequests)
            .where(
              and(
                eq(contentRequests.placeId, places.id),
                eq(contentRequests.kind, "guide"),
                inArray(contentRequests.status, ["pending", "in_progress"]),
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(places.createdAt), asc(places.slug))
    .limit(opts.limit);
  return rows.map((r) => toQueuePlace(r as PlaceRow));
}

/**
 * Misma regla que `audioJobsFor` sin `force`: la variante hace falta si existe su guion
 * (`short` solo en guías generales con texto) y no hay audio con `contentVersion >= guía`.
 */
function variantNeedsAudio(db: ScriptDb, variant: "long" | "short") {
  const missing = notExists(
    db
      .select({ one: sql`1` })
      .from(guideAudios)
      .where(
        and(
          eq(guideAudios.guideId, guides.id),
          eq(guideAudios.variant, variant),
          sql`${guideAudios.contentVersion} >= ${guides.contentVersion}`,
        ),
      ),
  );
  if (variant === "long") return missing;
  return and(
    isNull(guides.stopPosition),
    sql`coalesce(${guides.scriptShort}, '') ~ '\S'`,
    missing,
  )!;
}

export async function listGuideAudioRows(
  db: ScriptDb,
  filter: {
    guideIds?: string[];
    guideSlug?: string;
    placeSlug?: string;
    /** Solo guías con alguna variante sin audio al día (filtrado en SQL). */
    needingAudio?: boolean;
    limit?: number;
  },
): Promise<GuideAudioRow[]> {
  if (filter.guideIds && filter.guideIds.length === 0) return [];
  const conditions: SQL[] = [];
  if (filter.needingAudio) {
    conditions.push(or(variantNeedsAudio(db, "long"), variantNeedsAudio(db, "short"))!);
  }
  if (filter.guideIds) conditions.push(inArray(guides.id, filter.guideIds));
  if (filter.guideSlug) conditions.push(eq(guides.slug, filter.guideSlug));
  if (filter.placeSlug) conditions.push(eq(places.slug, filter.placeSlug));

  const guideRows = await db
    .select({
      guideId: guides.id,
      guideSlug: guides.slug,
      placeSlug: places.slug,
      placeName: places.name,
      title: guides.title,
      stopPosition: guides.stopPosition,
      contentVersion: guides.contentVersion,
      contentHash: guides.contentHash,
      scriptLong: guides.scriptLong,
      scriptShort: guides.scriptShort,
    })
    .from(guides)
    .innerJoin(places, eq(places.id, guides.placeId))
    .where(and(...conditions))
    .orderBy(asc(places.slug), sql`${guides.stopPosition} asc nulls first`, asc(guides.slug))
    .limit(filter.limit ?? 100000);
  if (guideRows.length === 0) return [];

  const audioRows = await db
    .select({
      guideId: guideAudios.guideId,
      variant: guideAudios.variant,
      contentVersion: guideAudios.contentVersion,
      sha256: guideAudios.sha256,
      url: guideAudios.url,
    })
    .from(guideAudios)
    .where(
      inArray(
        guideAudios.guideId,
        guideRows.map((g) => g.guideId),
      ),
    );
  const byGuide = new Map<string, GuideAudioRow["audios"]>();
  for (const a of audioRows) {
    const list = byGuide.get(a.guideId) ?? [];
    list.push({
      variant: a.variant,
      contentVersion: a.contentVersion,
      sha256: a.sha256,
      url: a.url,
    });
    byGuide.set(a.guideId, list);
  }
  return guideRows.map((g) => ({ ...g, audios: byGuide.get(g.guideId) ?? [] }));
}

export type GuideNeedingAudio = {
  guideSlug: string;
  placeSlug: string;
  title: string;
  stopPosition: number | null;
  contentVersion: number;
  missing: AudioVariant[];
};

/** Resumen ligero (sin guiones) de las guías con audio pendiente; el filtro corre en SQL. */
export async function listGuidesNeedingAudio(
  db: ScriptDb,
  opts: { limit?: number } = {},
): Promise<GuideNeedingAudio[]> {
  const longNeeds = variantNeedsAudio(db, "long");
  const shortNeeds = variantNeedsAudio(db, "short");
  const rows = await db
    .select({
      guideSlug: guides.slug,
      placeSlug: places.slug,
      title: guides.title,
      stopPosition: guides.stopPosition,
      contentVersion: guides.contentVersion,
      longNeeded: sql<boolean>`${longNeeds}`,
      shortNeeded: sql<boolean>`${shortNeeds}`,
    })
    .from(guides)
    .innerJoin(places, eq(places.id, guides.placeId))
    .where(or(longNeeds, shortNeeds))
    .orderBy(asc(places.slug), sql`${guides.stopPosition} asc nulls first`, asc(guides.slug))
    .limit(opts.limit ?? 100000);
  return rows.map((r) => ({
    guideSlug: r.guideSlug,
    placeSlug: r.placeSlug,
    title: r.title,
    stopPosition: r.stopPosition,
    contentVersion: r.contentVersion,
    missing: [
      ...(r.longNeeded ? (["long"] as const) : []),
      ...(r.shortNeeded ? (["short"] as const) : []),
    ],
  }));
}

export async function countGuidesNeedingAudio(db: ScriptDb): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(guides)
    .innerJoin(places, eq(places.id, guides.placeId))
    .where(or(variantNeedsAudio(db, "long"), variantNeedsAudio(db, "short")));
  return row.n;
}

export type ShowGuide = {
  slug: string;
  title: string;
  summary: string;
  body: string;
  scriptLong: string;
  scriptShort: string | null;
  sources: unknown;
  contentVersion: number;
  stopPosition: number | null;
  updatedAt: string;
  audios: { variant: string; contentVersion: number; durationSeconds: number }[];
  asContent: Omit<GuideContent, "audio">;
};

export type ShowPlace = {
  slug: string;
  name: string;
  summary: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  lat: number;
  lng: number;
  origin: string;
  categories: string[];
  sources: unknown;
  wikidataId: string | null;
  osm: { type: string; id: number } | null;
  guides: ShowGuide[];
  openRequests: {
    id: string;
    kind: RequestKind;
    status: RequestStatus;
    note: string | null;
    createdAt: string;
  }[];
};

export async function getPlaceForShow(
  db: ScriptDb,
  placeSlug: string,
): Promise<ShowPlace | null> {
  const place = await db.query.places.findFirst({
    where: eq(places.slug, placeSlug),
    with: {
      guides: {
        orderBy: [sql`${guides.stopPosition} asc nulls first`, asc(guides.slug)],
        with: { audios: true },
      },
      contentRequests: {
        // route no es del lugar (solo punto de partida); se resuelve con `apply-route` (#85).
        where: and(
          inArray(contentRequests.status, ["pending", "in_progress"]),
          inArray(contentRequests.kind, ["guide", "stops", "audio"]),
        ),
        orderBy: [asc(contentRequests.createdAt)],
      },
    },
  });
  if (!place) return null;
  return {
    slug: place.slug,
    name: place.name,
    summary: place.summary,
    address: place.address,
    city: place.city,
    country: place.country,
    lat: place.lat,
    lng: place.lng,
    origin: place.origin,
    categories: place.categories,
    sources: place.sources,
    wikidataId: place.wikidataId,
    osm: place.osmType !== null && place.osmId !== null ? { type: place.osmType, id: place.osmId } : null,
    guides: place.guides.map((g) => ({
      slug: g.slug,
      title: g.title,
      summary: g.summary,
      body: g.body,
      scriptLong: g.scriptLong,
      scriptShort: g.scriptShort,
      sources: g.sources,
      contentVersion: g.contentVersion,
      stopPosition: g.stopPosition,
      updatedAt: g.updatedAt.toISOString(),
      audios: g.audios.map((a) => ({
        variant: a.variant,
        contentVersion: a.contentVersion,
        durationSeconds: a.durationSeconds,
      })),
      asContent: {
        schemaVersion: 1,
        slug: g.slug,
        placeSlug: place.slug,
        ...(g.stopPosition !== null ? { stop: { order: g.stopPosition } } : {}),
        language: "es",
        title: g.title,
        summary: g.summary,
        body: g.body,
        script: { long: g.scriptLong, ...(g.scriptShort ? { short: g.scriptShort } : {}) },
        contentVersion: g.contentVersion,
        sources: g.sources as GuideContent["sources"],
        metadata: { generatedBy: "rumbo-db", generatedAt: g.updatedAt.toISOString() },
      },
    })),
    openRequests: place.contentRequests.map((r) => ({
      id: r.id,
      kind: r.kind,
      status: r.status,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export type WorkerStats = {
  places: { total: number; curated: number; osm: number; wikipedia: number };
  guides: { overview: number; stops: number; withoutCurrentAudio: number };
  audios: { total: number; long: number; short: number };
  routes: number;
  requests: Record<RequestStatus, number>;
};

export async function loadStats(db: ScriptDb): Promise<WorkerStats> {
  const [p] = await db
    .select({
      total: sql<number>`count(*)::int`,
      curated: sql<number>`(count(*) filter (where ${places.origin} = 'curated'))::int`,
      osm: sql<number>`(count(*) filter (where ${places.origin} = 'osm'))::int`,
      wikipedia: sql<number>`(count(*) filter (where ${places.origin} = 'wikipedia'))::int`,
    })
    .from(places);
  const [g] = await db
    .select({
      overview: sql<number>`(count(*) filter (where ${guides.stopPosition} is null))::int`,
      stops: sql<number>`(count(*) filter (where ${guides.stopPosition} is not null))::int`,
    })
    .from(guides);
  const [a] = await db
    .select({
      total: sql<number>`count(*)::int`,
      long: sql<number>`(count(*) filter (where ${guideAudios.variant} = 'long'))::int`,
      short: sql<number>`(count(*) filter (where ${guideAudios.variant} = 'short'))::int`,
    })
    .from(guideAudios);
  const [r] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(routes)
    .where(isNull(routes.userId));
  const reqRows = await db
    .select({ status: contentRequests.status, n: sql<number>`count(*)::int` })
    .from(contentRequests)
    .groupBy(contentRequests.status);
  const requests: Record<RequestStatus, number> = {
    pending: 0,
    in_progress: 0,
    done: 0,
    failed: 0,
  };
  for (const row of reqRows) requests[row.status] = row.n;

  const withoutCurrentAudio = await countGuidesNeedingAudio(db);

  return {
    places: p,
    guides: { overview: g.overview, stops: g.stops, withoutCurrentAudio },
    audios: a,
    routes: r.total,
    requests,
  };
}

export async function getRequest(
  db: ScriptDb,
  id: string,
): Promise<(QueueRequest & { guideId: string | null }) | null> {
  const rows = await db
    .select(requestSelect)
    .from(contentRequests)
    .leftJoin(places, eq(places.id, contentRequests.placeId))
    .leftJoin(guides, eq(guides.id, contentRequests.guideId))
    .where(eq(contentRequests.id, id))
    .limit(1);
  return rows[0] ? toQueueRequest(rows[0] as RequestRow) : null;
}

/** Lugares (con estado de guía/audio) y rutas curadas de una zona. Solo lectura, acotado por bbox. */
export async function listCatalogInBbox(
  db: ScriptDb,
  bbox: [number, number, number, number],
  opts: { limit: number },
): Promise<CatalogView> {
  const [w, s, e, n] = bbox;
  const clat = (s + n) / 2;
  const clng = (w + e) / 2;
  const k = Math.cos((clat * Math.PI) / 180);
  const rows = await db
    .select({
      ...placeColumns,
      summary: places.summary,
      estimatedVisitMinutes: places.estimatedVisitMinutes,
      hasGuide: sql<boolean>`exists (select 1 from ${guides} g where g.place_id = ${places}.id and g.stop_position is null)`,
      hasAudio: sql<boolean>`exists (select 1 from ${guides} g join ${guideAudios} ga on ga.guide_id = g.id where g.place_id = ${places}.id and g.stop_position is null and ga.variant = 'long' and ga.content_version >= g.content_version)`,
      stops: sql<number>`(select count(*)::int from ${guides} g where g.place_id = ${places}.id and g.stop_position is not null)`,
    })
    .from(places)
    .where(and(between(places.lat, s, n), between(places.lng, w, e)))
    .orderBy(
      sql`power(${places.lat} - ${clat}, 2) + power((${places.lng} - ${clng}) * ${k}, 2)`,
      asc(places.slug),
    )
    .limit(opts.limit + 1);

  const routeRows = await db.execute<{
    slug: string;
    name: string;
    description: string | null;
    places: string[];
  }>(sql`
    select r.slug, r.name, r.description, array_agg(p.slug order by ri.position) as places
    from routes r
    join route_items ri on ri.route_id = r.id
    join places p on p.id = ri.place_id
    where r.user_id is null and r.id in (
      select ri2.route_id from route_items ri2 join places p2 on p2.id = ri2.place_id
      where p2.lat between ${s} and ${n} and p2.lng between ${w} and ${e})
    group by r.id
    order by r.name
    limit 50
  `);

  const catalogPlaces: CatalogPlace[] = rows.slice(0, opts.limit).map((r) => ({
    slug: r.slug,
    name: r.name,
    summary: r.summary,
    city: r.city,
    country: r.country,
    lat: r.lat,
    lng: r.lng,
    categories: r.categories,
    origin: r.origin,
    estimatedVisitMinutes: r.estimatedVisitMinutes,
    wikidataId: r.wikidataId,
    osm: r.osmType !== null && r.osmId !== null ? { type: r.osmType, id: r.osmId } : null,
    hasGuide: r.hasGuide,
    hasAudio: r.hasAudio,
    stops: r.stops,
  }));
  const catalogRoutes: CatalogRoute[] = Array.from(routeRows, (r) => ({
    slug: r.slug,
    name: r.name,
    description: r.description,
    places: r.places,
  }));
  return { bbox, places: catalogPlaces, routes: catalogRoutes, truncated: rows.length > opts.limit };
}

/** Cierra una solicitud `route` abierta enlazándola a la ruta curada creada. */
export async function completeRouteRequest(
  tx: Tx,
  id: string,
  routeId: string,
): Promise<boolean> {
  const rows = await tx
    .update(contentRequests)
    .set({ status: "done", completedAt: sql`now()`, error: null, routeId })
    .where(
      and(
        eq(contentRequests.id, id),
        eq(contentRequests.kind, "route"),
        inArray(contentRequests.status, ["pending", "in_progress"]),
      ),
    )
    .returning({ id: contentRequests.id });
  return rows.length > 0;
}

export async function claimRequest(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx
    .update(contentRequests)
    .set({ status: "in_progress", claimedAt: sql`now()`, error: null })
    .where(
      and(
        eq(contentRequests.id, id),
        or(
          eq(contentRequests.status, "pending"),
          and(
            eq(contentRequests.status, "in_progress"),
            sql`${contentRequests.claimedAt} < ${staleBefore()}`,
          ),
        ),
      ),
    )
    .returning({ id: contentRequests.id });
  return rows.length > 0;
}

export async function completeRequest(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx
    .update(contentRequests)
    .set({ status: "done", completedAt: sql`now()`, error: null })
    .where(
      and(
        eq(contentRequests.id, id),
        inArray(contentRequests.status, ["pending", "in_progress"]),
      ),
    )
    .returning({ id: contentRequests.id });
  return rows.length > 0;
}

export async function failRequest(
  tx: Tx,
  id: string,
  reason: string,
): Promise<boolean> {
  const rows = await tx
    .update(contentRequests)
    .set({ status: "failed", error: reason.slice(0, 2000) })
    .where(
      and(
        eq(contentRequests.id, id),
        inArray(contentRequests.status, ["pending", "in_progress"]),
      ),
    )
    .returning({ id: contentRequests.id });
  return rows.length > 0;
}
