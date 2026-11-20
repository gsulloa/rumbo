import "server-only";
import { and, asc, desc, eq, exists, notExists, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { places, tripItems, trips, visits } from "@/db/schema";
import { getRouteGraph } from "@/server/routes";
import type { TripItemRef } from "@/lib/route-tree";
import {
  latestVisitByPlace,
  nextPendingPlaceId,
  tripStopIds,
  withStatuses,
  type RunVisit,
  type RunVisitStatus,
} from "@/lib/trip-run";

// `userId` siempre viene de `requireUser()`; `trip_items` no tiene `user_id`:
// siempre con join a `trips` filtrado por usuario. Nunca se recibe ni guarda la
// ubicación del usuario.

export type { RunVisit } from "@/lib/trip-run";
export type TripRunState = { visits: RunVisit[]; currentPlaceId: string | null };
export type VisitResult =
  | { ok: true; trip: TripRunState | null; duplicate?: true }
  | { ok: false; error: string };
export type UndoVisitResult =
  | { ok: true; placeId: string; trip: TripRunState }
  | { ok: false; error: string };
export type SetCurrentResult = { ok: true } | { ok: false; error: string };

const MAX_VISITS = 1000;

type Db = ReturnType<typeof getDb>;

function isUuid(id: string): boolean {
  return z.uuid().safeParse(id).success;
}

function visitsQuery(db: Db, userId: string, tripId?: string) {
  return db
    .select({
      id: visits.id,
      placeId: visits.placeId,
      status: visits.status,
      visitedAt: visits.visitedAt,
      notes: visits.notes,
    })
    .from(visits)
    .where(
      tripId
        ? and(eq(visits.userId, userId), eq(visits.tripId, tripId))
        : eq(visits.userId, userId),
    )
    // desc + limit: se quedan las más recientes; los consumidores revierten a orden cronológico.
    .orderBy(desc(visits.visitedAt), desc(visits.createdAt), desc(visits.id))
    .limit(MAX_VISITS);
}

/** `visitsQuery` devuelve de más nueva a más vieja; los consumidores esperan cronológico. */
function chronological(rows: RunVisit[]): RunVisit[] {
  return [...rows].reverse();
}

export async function listVisits(
  userId: string,
  opts: { tripId?: string } = {},
): Promise<RunVisit[]> {
  if (opts.tripId !== undefined && !isUuid(opts.tripId)) return [];
  return chronological(await visitsQuery(getDb(), userId, opts.tripId));
}

async function loadTripContext(
  userId: string,
  tripId: string,
): Promise<{ stopIds: string[]; visits: RunVisit[]; currentPlaceId: string | null } | null> {
  if (!isUuid(tripId)) return null;
  const db = getDb();
  const [tripRows, itemRows, visitRows] = await db.batch([
    db
      .select({ id: trips.id, currentPlaceId: trips.currentPlaceId })
      .from(trips)
      .where(and(eq(trips.id, tripId), eq(trips.userId, userId)))
      .limit(1),
    db
      .select({ placeId: tripItems.placeId, routeId: tripItems.routeId })
      .from(tripItems)
      .innerJoin(trips, eq(trips.id, tripItems.tripId))
      .where(and(eq(tripItems.tripId, tripId), eq(trips.userId, userId)))
      .orderBy(asc(tripItems.position)),
    visitsQuery(db, userId, tripId),
  ]);
  const trip = tripRows[0];
  if (!trip) return null;
  const items: TripItemRef[] = [];
  for (const row of itemRows) {
    if (row.placeId) items.push({ kind: "place", placeId: row.placeId });
    else if (row.routeId) items.push({ kind: "route", routeId: row.routeId });
  }
  const routeIds = [...new Set(items.flatMap((i) => (i.kind === "route" ? [i.routeId] : [])))];
  const graph = routeIds.length > 0 ? await getRouteGraph(userId, routeIds) : { routes: [] };
  return {
    stopIds: tripStopIds(items, graph.routes),
    visits: chronological(visitRows),
    currentPlaceId: trip.currentPlaceId,
  };
}

async function recordVisit(
  userId: string,
  placeId: string,
  status: RunVisitStatus,
  opts: { tripId?: string; notes?: string | null },
): Promise<VisitResult> {
  if (!isUuid(placeId)) return { ok: false, error: "El lugar no existe." };
  const trimmed = status === "visited" ? opts.notes?.trim() : undefined;
  const notes = trimmed ? trimmed.slice(0, 500) : null;
  const db = getDb();
  const { tripId } = opts;

  if (!tripId) {
    // El lugar es catálogo común: basta con que exista.
    const exists = await db
      .select({ id: places.id })
      .from(places)
      .where(eq(places.id, placeId))
      .limit(1);
    if (exists.length === 0) return { ok: false, error: "El lugar no existe." };
    try {
      await db.insert(visits).values({ userId, placeId, status, notes });
    } catch (err) {
      console.error(err);
      return { ok: false, error: "No se pudo guardar la visita. Intenta de nuevo." };
    }
    return { ok: true, trip: null };
  }

  const ctx = await loadTripContext(userId, tripId);
  if (!ctx) return { ok: false, error: "El viaje no existe." };
  if (!ctx.stopIds.includes(placeId)) return { ok: false, error: "Ese lugar no es parte del viaje." };
  const last = latestVisitByPlace(ctx.visits).get(placeId);
  if (status === "visited" && last?.status === "visited") {
    return {
      ok: true,
      duplicate: true,
      trip: { visits: ctx.visits, currentPlaceId: ctx.currentPlaceId },
    };
  }
  if (status === "skipped" && last) return { ok: false, error: "Esta parada ya está marcada." };

  const visit: RunVisit = { id: crypto.randomUUID(), placeId, status, visitedAt: new Date(), notes };
  const after = [...ctx.visits, visit];
  const next = nextPendingPlaceId(withStatuses(ctx.stopIds, after), placeId) ?? placeId;
  const already = db
    .select({ one: sql`1` })
    .from(visits)
    .where(
      and(
        eq(visits.userId, userId),
        eq(visits.tripId, tripId),
        eq(visits.placeId, placeId),
        status === "visited" ? eq(visits.status, "visited") : undefined,
      ),
    );
  const inserted = db
    .select({ one: sql`1` })
    .from(visits)
    .where(and(eq(visits.id, visit.id), eq(visits.userId, userId)));
  let duplicate = false;
  try {
    // Idempotente sin restricción única: una parada admite varias filas (skip→visited, deshacer→marcar).
    const [lockRows, insertedRows] = await db.batch([
      // 1) Serializa escrituras concurrentes del mismo viaje (batch = transacción en neon-http).
      db
        .select({ id: trips.id })
        .from(trips)
        .where(and(eq(trips.id, tripId), eq(trips.userId, userId)))
        .for("update"),
      // 2) Inserta solo si el viaje es del usuario y la parada no está ya marcada.
      db
        .insert(visits)
        .select(
          db
            .select({
              id: sql`${visit.id}::uuid`.as("id"),
              userId: sql`${userId}::uuid`.as("user_id"),
              placeId: sql`${placeId}::uuid`.as("place_id"),
              tripId: trips.id,
              status: sql`${status}::visit_status`.as("status"),
              visitedAt: sql`${visit.visitedAt.toISOString()}::timestamptz`.as("visited_at"),
              notes: sql`${notes}::text`.as("notes"),
              createdAt: sql`now()`.as("created_at"),
              updatedAt: sql`now()`.as("updated_at"),
            })
            .from(trips)
            .where(and(eq(trips.id, tripId), eq(trips.userId, userId), notExists(already))),
        )
        .returning({ id: visits.id }),
      // 3) Mueve la parada actual solo si la visita de este request quedó insertada.
      db
        .update(trips)
        .set({ currentPlaceId: next })
        .where(and(eq(trips.id, tripId), eq(trips.userId, userId), exists(inserted))),
    ]);
    if (lockRows.length === 0) return { ok: false, error: "El viaje no existe." };
    if (insertedRows.length === 0) {
      if (status !== "visited") return { ok: false, error: "Esta parada ya está marcada." };
      duplicate = true;
    }
  } catch (err) {
    console.error(err);
    return { ok: false, error: "No se pudo guardar la visita. Intenta de nuevo." };
  }
  if (duplicate) {
    const fresh = await loadTripContext(userId, tripId);
    return {
      ok: true,
      duplicate: true,
      trip: fresh ? { visits: fresh.visits, currentPlaceId: fresh.currentPlaceId } : null,
    };
  }
  return { ok: true, trip: { visits: after, currentPlaceId: next } };
}

export function markVisited(
  userId: string,
  placeId: string,
  opts: { tripId?: string; notes?: string | null } = {},
): Promise<VisitResult> {
  return recordVisit(userId, placeId, "visited", opts);
}

export function markSkipped(
  userId: string,
  placeId: string,
  opts: { tripId?: string } = {},
): Promise<VisitResult> {
  return recordVisit(userId, placeId, "skipped", { tripId: opts.tripId, notes: null });
}

export async function undoLastVisit(userId: string, tripId: string): Promise<UndoVisitResult> {
  const ctx = await loadTripContext(userId, tripId);
  if (!ctx) return { ok: false, error: "El viaje no existe." };
  const last = ctx.visits.at(-1);
  if (!last) return { ok: false, error: "No hay nada que deshacer." };
  const db = getDb();
  try {
    await db.batch([
      db
        .delete(visits)
        .where(and(eq(visits.id, last.id), eq(visits.userId, userId), eq(visits.tripId, tripId))),
      db
        .update(trips)
        .set({ currentPlaceId: last.placeId })
        .where(and(eq(trips.id, tripId), eq(trips.userId, userId))),
    ]);
  } catch (err) {
    console.error(err);
    return { ok: false, error: "No se pudo deshacer. Intenta de nuevo." };
  }
  return {
    ok: true,
    placeId: last.placeId,
    trip: { visits: ctx.visits.slice(0, -1), currentPlaceId: last.placeId },
  };
}

export async function setTripCurrentPlace(
  userId: string,
  tripId: string,
  placeId: string,
): Promise<SetCurrentResult> {
  const ctx = await loadTripContext(userId, tripId);
  if (!ctx) return { ok: false, error: "El viaje no existe." };
  if (!ctx.stopIds.includes(placeId)) return { ok: false, error: "Ese lugar no es parte del viaje." };
  try {
    await getDb()
      .update(trips)
      .set({ currentPlaceId: placeId })
      .where(and(eq(trips.id, tripId), eq(trips.userId, userId)));
  } catch (err) {
    console.error(err);
    return { ok: false, error: "No se pudo guardar la parada actual." };
  }
  return { ok: true };
}
