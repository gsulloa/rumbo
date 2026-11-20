"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { PlaceRequestState } from "@/lib/content-requests";
import { requireUser } from "@/server/auth";
import {
  cancelContentRequest,
  createContentRequest,
  type CreateRequestResult,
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
