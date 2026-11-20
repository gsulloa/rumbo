"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/server/auth";
import {
  markSkipped,
  markVisited,
  setTripCurrentPlace,
  undoLastVisit,
  type SetCurrentResult,
  type UndoVisitResult,
  type VisitResult,
} from "@/server/visits";

const markSchema = z.object({
  tripId: z.uuid(),
  placeId: z.uuid(),
  notes: z.string().trim().max(500, "La nota admite hasta 500 caracteres.").optional(),
});
const placeInTripSchema = z.object({ tripId: z.uuid(), placeId: z.uuid() });
const tripSchema = z.object({ tripId: z.uuid() });

const INVALID = "Datos inválidos.";

function revalidateTrip(tripId: string, withPlaces: boolean) {
  revalidatePath("/viajes");
  revalidatePath(`/viajes/${tripId}`);
  if (withPlaces) {
    revalidatePath("/lugares");
    revalidatePath("/mapa");
  }
}

export async function markVisitedAction(input: unknown): Promise<VisitResult> {
  const parsed = markSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? INVALID };
  const userId = await requireUser();
  const { tripId, placeId, notes } = parsed.data;
  const result = await markVisited(userId, placeId, { tripId, notes });
  if (result.ok && !result.duplicate) revalidateTrip(tripId, true);
  return result;
}

export async function markSkippedAction(input: unknown): Promise<VisitResult> {
  const parsed = placeInTripSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? INVALID };
  const userId = await requireUser();
  const { tripId, placeId } = parsed.data;
  const result = await markSkipped(userId, placeId, { tripId });
  if (result.ok) revalidateTrip(tripId, true);
  return result;
}

export async function undoLastVisitAction(input: unknown): Promise<UndoVisitResult> {
  const parsed = tripSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? INVALID };
  const userId = await requireUser();
  const result = await undoLastVisit(userId, parsed.data.tripId);
  if (result.ok) revalidateTrip(parsed.data.tripId, true);
  return result;
}

export async function setTripCurrentPlaceAction(input: unknown): Promise<SetCurrentResult> {
  const parsed = placeInTripSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? INVALID };
  const userId = await requireUser();
  const { tripId, placeId } = parsed.data;
  const result = await setTripCurrentPlace(userId, tripId, placeId);
  if (result.ok) revalidateTrip(tripId, false);
  return result;
}
