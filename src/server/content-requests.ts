import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { routeNestingErrorMessage } from "@/db/route-nesting";
import {
  contentRequests,
  guideAudios,
  guides,
  places,
  type ContentRequestKind,
  type ContentRequestStatus,
} from "@/db/schema";
import { encodeRequestCursor } from "@/lib/content-requests";

// userId siempre viene de requireUser(); ids del cliente solo identifican, nunca autorizan.
// Lugares y guías son catálogo común (se validan como existentes, sin filtro de usuario); las
// solicitudes son personales (insert/listado/cancelación con user_id). La abierta es única por
// lugar+tipo (o por guía) sin importar quién la pidió: `duplicate: true` cubre ambos casos.

export const REQUESTS_PAGE_SIZE = 20;

export type CreateRequestInput =
  | { kind: "guide" | "stops"; placeId: string; note: string | null }
  | { kind: "audio"; placeId: string; guideId: string };
export type CreateRequestResult = { ok: true; duplicate: boolean } | { ok: false; error: string };

export async function createContentRequest(
  userId: string,
  input: CreateRequestInput,
): Promise<CreateRequestResult> {
  const db = getDb();

  if (input.kind === "audio") {
    const [row] = await db
      .select({
        placeId: places.id,
        guideId: guides.id,
        hasAudio: sql<boolean>`exists (select 1 from ${guideAudios} ga where ga.guide_id = ${guides.id} and ga.variant = 'long' and ga.content_version >= ${guides.contentVersion})`,
      })
      .from(places)
      .leftJoin(guides, and(eq(guides.id, input.guideId), eq(guides.placeId, places.id)))
      .where(eq(places.id, input.placeId))
      .limit(1);
    if (!row) return { ok: false, error: "El lugar no existe." };
    if (!row.guideId) return { ok: false, error: "La guía no existe." };
    if (row.hasAudio) return { ok: false, error: "Esta guía ya tiene audio." };
  } else {
    const [row] = await db
      .select({ id: places.id })
      .from(places)
      .where(eq(places.id, input.placeId))
      .limit(1);
    if (!row) return { ok: false, error: "El lugar no existe." };
  }

  try {
    const inserted = await db
      .insert(contentRequests)
      .values({
        userId,
        kind: input.kind,
        placeId: input.placeId,
        guideId: input.kind === "audio" ? input.guideId : null,
        note: input.kind === "audio" ? null : input.note,
      })
      .onConflictDoNothing()
      .returning({ id: contentRequests.id });
    return { ok: true, duplicate: inserted.length === 0 };
  } catch (err) {
    const message = routeNestingErrorMessage(err);
    if (message) return { ok: false, error: message };
    console.error("createContentRequest failed", err);
    return { ok: false, error: "No se pudo guardar la solicitud. Intenta de nuevo." };
  }
}

export type ContentRequestListItem = {
  id: string;
  kind: ContentRequestKind;
  status: ContentRequestStatus;
  note: string | null;
  error: string | null;
  createdAt: Date;
  completedAt: Date | null;
  place: { slug: string; name: string };
  guide: { title: string; stopPosition: number | null } | null;
};

export async function listContentRequests(
  userId: string,
  opts: { cursor: { createdAt: string; id: string } | null },
): Promise<{ items: ContentRequestListItem[]; nextCursor: string | null }> {
  const { cursor } = opts;
  const rows = await getDb()
    .select({
      id: contentRequests.id,
      kind: contentRequests.kind,
      status: contentRequests.status,
      note: contentRequests.note,
      error: contentRequests.error,
      createdAt: contentRequests.createdAt,
      createdAtMicros: sql<string>`to_char(${contentRequests.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      completedAt: contentRequests.completedAt,
      placeSlug: places.slug,
      placeName: places.name,
      guideTitle: guides.title,
      guideStopPosition: guides.stopPosition,
      hasGuide: guides.id,
    })
    .from(contentRequests)
    .innerJoin(places, eq(places.id, contentRequests.placeId))
    .leftJoin(guides, eq(guides.id, contentRequests.guideId))
    .where(
      and(
        eq(contentRequests.userId, userId),
        cursor
          ? sql`(${contentRequests.createdAt}, ${contentRequests.id}) < (${cursor.createdAt}::timestamptz, ${cursor.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(desc(contentRequests.createdAt), desc(contentRequests.id))
    .limit(REQUESTS_PAGE_SIZE + 1);

  const hasMore = rows.length > REQUESTS_PAGE_SIZE;
  const page = hasMore ? rows.slice(0, REQUESTS_PAGE_SIZE) : rows;
  const last = page[page.length - 1];
  return {
    items: page.map((r) => ({
      id: r.id,
      kind: r.kind,
      status: r.status,
      note: r.note,
      error: r.error,
      createdAt: r.createdAt,
      completedAt: r.completedAt,
      place: { slug: r.placeSlug, name: r.placeName },
      guide:
        r.hasGuide && r.guideTitle !== null
          ? { title: r.guideTitle, stopPosition: r.guideStopPosition }
          : null,
    })),
    nextCursor: hasMore && last ? encodeRequestCursor(last.createdAtMicros, last.id) : null,
  };
}

export async function cancelContentRequest(
  userId: string,
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "La solicitud no existe." };
  const deleted = await getDb()
    .delete(contentRequests)
    .where(
      and(
        eq(contentRequests.id, id),
        eq(contentRequests.userId, userId),
        eq(contentRequests.status, "pending"),
      ),
    )
    .returning({ id: contentRequests.id });
  if (deleted.length === 0) {
    return { ok: false, error: "Solo se pueden cancelar solicitudes pendientes." };
  }
  return { ok: true };
}
