"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/server/auth";
import {
  createRoute,
  deleteRoute,
  updateRoute,
  type RouteDeleteResult,
  type RouteWriteResult,
} from "@/server/routes";

const itemSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("place"), placeId: z.uuid() }),
  z.object({ kind: z.literal("route"), routeId: z.uuid() }),
]);
const routeInputSchema = z.object({
  name: z.string().trim().min(1, "Ponle un nombre a la ruta.").max(120),
  description: z
    .string()
    .trim()
    .max(2000)
    .nullish()
    .transform((v) => (v ? v : null)),
  items: z.array(itemSchema).min(1, "Agrega al menos un lugar o una ruta.").max(100),
});
const idSchema = z.uuid();

const INVALID = "Datos inválidos.";

export async function createRouteAction(input: unknown): Promise<RouteWriteResult> {
  const parsed = routeInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? INVALID };
  const userId = await requireUser();
  const result = await createRoute(userId, parsed.data);
  if (result.ok) revalidatePath("/rutas");
  return result;
}

export async function updateRouteAction(id: unknown, input: unknown): Promise<RouteWriteResult> {
  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) return { ok: false, error: INVALID };
  const parsed = routeInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? INVALID };
  const userId = await requireUser();
  const result = await updateRoute(userId, parsedId.data, parsed.data);
  if (result.ok) {
    revalidatePath("/rutas");
    revalidatePath(`/rutas/${parsedId.data}`);
  }
  return result;
}

export async function deleteRouteAction(id: unknown): Promise<RouteDeleteResult> {
  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) return { ok: false, error: INVALID };
  const userId = await requireUser();
  const result = await deleteRoute(userId, parsedId.data);
  if (result.ok) revalidatePath("/rutas");
  return result;
}
