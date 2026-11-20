"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/server/auth";
import { savePlace, unsavePlace, type LibraryWriteResult } from "@/server/library";

const placeIdSchema = z.uuid();
const INVALID = "Datos inválidos.";

function revalidateLibrary() {
  revalidatePath("/lugares");
  revalidatePath("/lugares/[slug]", "page");
}

export async function savePlaceAction(placeId: unknown): Promise<LibraryWriteResult> {
  const parsed = placeIdSchema.safeParse(placeId);
  if (!parsed.success) return { ok: false, error: INVALID };
  const userId = await requireUser();
  const result = await savePlace(userId, parsed.data);
  if (result.ok) revalidateLibrary();
  return result;
}

export async function unsavePlaceAction(placeId: unknown): Promise<LibraryWriteResult> {
  const parsed = placeIdSchema.safeParse(placeId);
  if (!parsed.success) return { ok: false, error: INVALID };
  const userId = await requireUser();
  const result = await unsavePlace(userId, parsed.data);
  if (result.ok) revalidateLibrary();
  return result;
}
