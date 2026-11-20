"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { PlaceRequestState } from "@/lib/content-requests";
import { requireUser } from "@/server/auth";
import { ROUTE_NOTE_MAX, ROUTE_NOTE_MIN, routeBriefSchema } from "@/lib/route-requests";
import {
  cancelContentRequest,
  createContentRequest,
  createRouteRequest,
  type CreateRequestResult,
  type CreateRouteRequestResult,
} from "@/server/content-requests";
import { getPlaceDetail, placeRequestStateFromDetail } from "@/server/guides";

const noteSchema = z
  .string()
  .trim()
  .max(500, "La nota admite hasta 500 caracteres.")
  .transform((s) => (s === "" ? null : s))
  .nullable()
  .optional();
const requestSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("guide"), placeId: z.uuid(), note: noteSchema }),
  z.object({ kind: z.literal("stops"), placeId: z.uuid(), note: noteSchema }),
  z.object({ kind: z.literal("audio"), placeId: z.uuid(), guideId: z.uuid() }),
]);
const routeRequestSchema = z.object({
  note: z
    .string()
    .trim()
    .min(ROUTE_NOTE_MIN, "Cuéntanos en al menos 10 caracteres qué ruta quieres.")
    .max(ROUTE_NOTE_MAX, "El texto admite hasta 500 caracteres."),
  brief: routeBriefSchema,
  startPlaceId: z.uuid().nullable(),
});
const cancelSchema = z.object({ id: z.uuid() });

const INVALID = "Datos inválidos.";

function revalidateRequests() {
  revalidatePath("/solicitudes");
  revalidatePath("/lugares/[slug]", "page");
}

export async function requestContentAction(input: unknown): Promise<CreateRequestResult> {
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? INVALID };
  const userId = await requireUser();
  const data = parsed.data;
  const result = await createContentRequest(
    userId,
    data.kind === "audio"
      ? { kind: "audio", placeId: data.placeId, guideId: data.guideId }
      : { kind: data.kind, placeId: data.placeId, note: data.note ?? null },
  );
  if (result.ok) revalidateRequests();
  return result;
}

export async function requestRouteAction(input: unknown): Promise<CreateRouteRequestResult> {
  const parsed = routeRequestSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    if (issue?.path[0] === "brief" && issue.path[1] === "area") {
      return { ok: false, error: "Elige la zona de la ruta." };
    }
    return { ok: false, error: issue?.message ?? INVALID };
  }
  const userId = await requireUser();
  const result = await createRouteRequest(userId, parsed.data);
  if (result.ok) revalidatePath("/solicitudes");
  return result;
}

export async function getPlaceRequestStateAction(
  placeId: unknown,
): Promise<PlaceRequestState | null> {
  const parsed = z.uuid().safeParse(placeId);
  if (!parsed.success) return null;
  const userId = await requireUser();
  const d = await getPlaceDetail(userId, parsed.data);
  if (!d) return null;
  return placeRequestStateFromDetail(d);
}

export async function cancelContentRequestAction(
  input: unknown,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = cancelSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? INVALID };
  const userId = await requireUser();
  const result = await cancelContentRequest(userId, parsed.data.id);
  if (result.ok) revalidateRequests();
  return result;
}
