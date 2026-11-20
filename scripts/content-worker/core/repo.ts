// Todas las queries reciben `userId` resuelto desde --email/RUMBO_OWNER_EMAIL; nunca del contenido ni de una solicitud.
import { and, asc, eq, inArray, isNull, notExists, or, sql } from "drizzle-orm";
import {
  type AudioVariant,
  contentRequests,
  guideAudios,
  guides,
  places,
  routes,
} from "../../../src/db/schema.ts";
import type { GuideContent } from "../../../src/lib/content/guide-content.ts";
import type { ScriptDb } from "../../content-import/core/db.ts";
import type { Tx } from "../../content-import/core/repo.ts";
import type {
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
  place: PlaceRow;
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
    place: toQueuePlace(r.place),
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
  userId: string,
  opts: { limit: number; kinds?: RequestKind[] },
): Promise<(QueueRequest & { guideId: string | null })[]> {
  const conditions = [
    eq(contentRequests.userId, userId),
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
    .innerJoin(places, and(eq(places.id, contentRequests.placeId), eq(places.userId, userId)))
    .leftJoin(guides, and(eq(guides.id, contentRequests.guideId), eq(guides.userId, userId)))
    .where(and(...conditions))
    .orderBy(asc(contentRequests.createdAt), asc(contentRequests.id))
    .limit(opts.limit);
  return rows.map((r) => toQueueRequest(r as RequestRow));
}

/** Lugares `curated`/`wikipedia` sin guía general y sin solicitud `guide` abierta. */
export async function listPlacesWithoutGuide(
  db: ScriptDb,
  userId: string,
  opts: { limit: number },
): Promise<QueuePlace[]> {
  const rows = await db
    .select(placeColumns)
    .from(places)
    .where(
      and(
        eq(places.userId, userId),
        inArray(places.origin, ["curated", "wikipedia"]),
        notExists(
          db
            .select({ one: sql`1` })
            .from(guides)
            .where(
              and(
                eq(guides.placeId, places.id),
                eq(guides.userId, userId),
                isNull(guides.stopPosition),
              ),
            ),
        ),
        notExists(
          db
            .select({ one: sql`1` })
            .from(contentRequests)
            .where(
              and(
                eq(contentRequests.placeId, places.id),
                eq(contentRequests.userId, userId),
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
  userId: string,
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
  const conditions = [eq(guides.userId, userId), eq(places.userId, userId)];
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
    .innerJoin(guides, eq(guides.id, guideAudios.guideId))
    .where(
      and(
        eq(guides.userId, userId),
        inArray(
          guideAudios.guideId,
          guideRows.map((g) => g.guideId),
        ),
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
  userId: string,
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
    .where(and(eq(guides.userId, userId), eq(places.userId, userId), or(longNeeds, shortNeeds)))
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

export async function countGuidesNeedingAudio(db: ScriptDb, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(guides)
    .innerJoin(places, eq(places.id, guides.placeId))
    .where(
      and(
        eq(guides.userId, userId),
        eq(places.userId, userId),
        or(variantNeedsAudio(db, "long"), variantNeedsAudio(db, "short")),
      ),
    );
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
  userId: string,
  placeSlug: string,
): Promise<ShowPlace | null> {
  const place = await db.query.places.findFirst({
    where: and(eq(places.userId, userId), eq(places.slug, placeSlug)),
    with: {
      guides: {
        where: eq(guides.userId, userId),
        orderBy: [sql`${guides.stopPosition} asc nulls first`, asc(guides.slug)],
        with: { audios: true },
      },
      contentRequests: {
        where: and(
          eq(contentRequests.userId, userId),
          inArray(contentRequests.status, ["pending", "in_progress"]),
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

export async function loadStats(db: ScriptDb, userId: string): Promise<WorkerStats> {
  const [p] = await db
    .select({
      total: sql<number>`count(*)::int`,
      curated: sql<number>`(count(*) filter (where ${places.origin} = 'curated'))::int`,
      osm: sql<number>`(count(*) filter (where ${places.origin} = 'osm'))::int`,
      wikipedia: sql<number>`(count(*) filter (where ${places.origin} = 'wikipedia'))::int`,
    })
    .from(places)
    .where(eq(places.userId, userId));
  const [g] = await db
    .select({
      overview: sql<number>`(count(*) filter (where ${guides.stopPosition} is null))::int`,
      stops: sql<number>`(count(*) filter (where ${guides.stopPosition} is not null))::int`,
    })
    .from(guides)
    .where(eq(guides.userId, userId));
  const [a] = await db
    .select({
      total: sql<number>`count(*)::int`,
      long: sql<number>`(count(*) filter (where ${guideAudios.variant} = 'long'))::int`,
      short: sql<number>`(count(*) filter (where ${guideAudios.variant} = 'short'))::int`,
    })
    .from(guideAudios)
    .innerJoin(guides, eq(guides.id, guideAudios.guideId))
    .where(eq(guides.userId, userId));
  const [r] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(routes)
    .where(eq(routes.userId, userId));
  const reqRows = await db
    .select({ status: contentRequests.status, n: sql<number>`count(*)::int` })
    .from(contentRequests)
    .where(eq(contentRequests.userId, userId))
    .groupBy(contentRequests.status);
  const requests: Record<RequestStatus, number> = {
    pending: 0,
    in_progress: 0,
    done: 0,
    failed: 0,
  };
  for (const row of reqRows) requests[row.status] = row.n;

  const withoutCurrentAudio = await countGuidesNeedingAudio(db, userId);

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
  userId: string,
  id: string,
): Promise<(QueueRequest & { guideId: string | null }) | null> {
  const rows = await db
    .select(requestSelect)
    .from(contentRequests)
    .innerJoin(places, and(eq(places.id, contentRequests.placeId), eq(places.userId, userId)))
    .leftJoin(guides, and(eq(guides.id, contentRequests.guideId), eq(guides.userId, userId)))
    .where(and(eq(contentRequests.id, id), eq(contentRequests.userId, userId)))
    .limit(1);
  return rows[0] ? toQueueRequest(rows[0] as RequestRow) : null;
}

export async function claimRequest(tx: Tx, userId: string, id: string): Promise<boolean> {
  const rows = await tx
    .update(contentRequests)
    .set({ status: "in_progress", claimedAt: sql`now()`, error: null })
    .where(
      and(
        eq(contentRequests.id, id),
        eq(contentRequests.userId, userId),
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

export async function completeRequest(tx: Tx, userId: string, id: string): Promise<boolean> {
  const rows = await tx
    .update(contentRequests)
    .set({ status: "done", completedAt: sql`now()`, error: null })
    .where(
      and(
        eq(contentRequests.id, id),
        eq(contentRequests.userId, userId),
        inArray(contentRequests.status, ["pending", "in_progress"]),
      ),
    )
    .returning({ id: contentRequests.id });
  return rows.length > 0;
}

export async function failRequest(
  tx: Tx,
  userId: string,
  id: string,
  reason: string,
): Promise<boolean> {
  const rows = await tx
    .update(contentRequests)
    .set({ status: "failed", error: reason.slice(0, 2000) })
    .where(
      and(
        eq(contentRequests.id, id),
        eq(contentRequests.userId, userId),
        inArray(contentRequests.status, ["pending", "in_progress"]),
      ),
    )
    .returning({ id: contentRequests.id });
  return rows.length > 0;
}
