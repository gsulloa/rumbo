"use server";

import { requireUser } from "@/server/auth";
import { findPlacesByOsmIds, type OsmPlaceMatch } from "@/server/places";
import { addOsmPlace } from "@/server/osm-places";
import { osmPlaceInputSchema, osmRefsInputSchema } from "@/lib/overpass";

export type AddOsmPlaceActionResult =
  | { ok: true; place: OsmPlaceMatch; created: boolean }
  | { ok: false; error: string };

export async function addOsmPlaceToLibrary(input: unknown): Promise<AddOsmPlaceActionResult> {
  const userId = await requireUser();
  const parsed = osmPlaceInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Datos del lugar no válidos." };
  try {
    const r = await addOsmPlace(userId, parsed.data);
    return { ok: true, ...r };
  } catch (e) {
    console.error("addOsmPlaceToLibrary", e);
    return {
      ok: false,
      error:
        e instanceof Error && e.message.startsWith("Ya tienes")
          ? e.message
          : "No se pudo agregar el lugar. Intenta de nuevo.",
    };
  }
}

export type MatchOsmPlacesResult =
  | { ok: true; matches: OsmPlaceMatch[] }
  | { ok: false; error: string };

export async function matchOsmPlaces(refs: unknown): Promise<MatchOsmPlacesResult> {
  const userId = await requireUser();
  const parsed = osmRefsInputSchema.safeParse(refs);
  if (!parsed.success) return { ok: false, error: "Referencias no válidas." };
  if (parsed.data.length === 0) return { ok: true, matches: [] };
  try {
    return { ok: true, matches: await findPlacesByOsmIds(userId, parsed.data) };
  } catch (e) {
    console.error("matchOsmPlaces", e);
    return { ok: false, error: "No se pudo consultar tu biblioteca." };
  }
}
