"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/server/auth";
import {
  createTrip,
  deleteTrip,
  updateTrip,
  type TripDeleteResult,
  type TripWriteResult,
} from "@/server/trips";

const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);
const itemSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("place"), placeId: z.uuid() }),
  z.object({ kind: z.literal("route"), routeId: z.uuid() }),
]);
const bboxSchema = z
  .tuple([lng, lat, lng, lat])
  .refine(([w, s, e, n]) => w <= e && s <= n, "Destino inválido.");
const tripInputSchema = z.object({
  name: z.string().trim().min(1, "Ponle un nombre al viaje.").max(120),
  destination: z.object(
    { name: z.string().trim().min(1).max(200), lat, lng, bbox: bboxSchema.nullable() },
    { error: "Elige un destino." },
  ),
  availableMinutes: z
    .number()
    .int()
    .min(15, "El tiempo mínimo es 15 min.")
    .max(1440, "El tiempo máximo es 24 h."),
  start: z.object({ lat, lng }).nullable(),
  items: z
    .array(itemSchema)
    .min(1, "Agrega al menos un lugar o una ruta.")
    .max(100)
    .refine(
      (xs) =>
        new Set(xs.map((i) => (i.kind === "place" ? `p:${i.placeId}` : `r:${i.routeId}`))).size ===
        xs.length,
      "El viaje repite un lugar o una ruta.",
    ),
});
const idSchema = z.uuid();

const INVALID = "Datos inválidos.";

export async function createTripAction(input: unknown): Promise<TripWriteResult> {
  const parsed = tripInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? INVALID };
  const userId = await requireUser();
  const result = await createTrip(userId, parsed.data);
  if (result.ok) {
    revalidatePath("/viajes");
    revalidatePath("/rutas");
  }
  return result;
}

export async function updateTripAction(id: unknown, input: unknown): Promise<TripWriteResult> {
  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) return { ok: false, error: INVALID };
  const parsed = tripInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? INVALID };
  const userId = await requireUser();
  const result = await updateTrip(userId, parsedId.data, parsed.data);
  if (result.ok) {
    revalidatePath("/viajes");
    revalidatePath(`/viajes/${parsedId.data}`);
    revalidatePath("/rutas");
  }
  return result;
}

export async function deleteTripAction(id: unknown): Promise<TripDeleteResult> {
  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) return { ok: false, error: INVALID };
  const userId = await requireUser();
  const result = await deleteTrip(userId, parsedId.data);
  if (result.ok) {
    revalidatePath("/viajes");
    revalidatePath("/rutas");
  }
  return result;
}
