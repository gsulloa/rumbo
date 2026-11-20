"use server";

import { requireUser } from "@/server/auth";
import { addWikipediaPlace, type WikipediaPlaceMatch } from "@/server/wikipedia-places";
import { wikiPlaceInputSchema } from "@/lib/wiki-geosearch";

export type AddWikipediaPlaceActionResult =
  | { ok: true; place: WikipediaPlaceMatch; created: boolean }
  | { ok: false; error: string };

export async function addWikipediaPlaceToLibrary(
  input: unknown,
): Promise<AddWikipediaPlaceActionResult> {
  const userId = await requireUser();
  const parsed = wikiPlaceInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Datos del lugar no válidos." };
  try {
    const r = await addWikipediaPlace(userId, parsed.data);
    return { ok: true, ...r };
  } catch (e) {
    console.error("addWikipediaPlaceToLibrary", e);
    return {
      ok: false,
      error:
        e instanceof Error && e.message.startsWith("Ya existe")
          ? e.message
          : "No se pudo agregar el lugar. Intenta de nuevo.",
    };
  }
}
