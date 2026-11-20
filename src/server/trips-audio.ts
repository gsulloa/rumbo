import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { guideAudios, guides } from "@/db/schema";
import { flattenTrip } from "@/lib/route-tree";
import { buildTripAudioManifest, type TripAudioManifest } from "@/lib/offline-set";
import type { TripDetail } from "@/server/trips";

// `trip` viene de getTripDetail(userId, …) (viaje validado por usuario); las guías son catálogo
// común (sin filtro de usuario).
export async function getTripAudioManifest(
  _userId: string,
  trip: Pick<TripDetail, "items" | "routes">,
): Promise<TripAudioManifest> {
  const stopPlaceIds = flattenTrip(trip.items, trip.routes).stops.map((s) => s.placeId);
  const unique = [...new Set(stopPlaceIds)];
  if (unique.length === 0) return { entries: [], totalBytes: 0 };

  const rows = await getDb()
    .select({
      placeId: guides.placeId,
      guideId: guides.id,
      language: guides.language,
      stopPosition: guides.stopPosition,
      variant: guideAudios.variant,
      url: guideAudios.url,
      bytes: guideAudios.bytes,
    })
    .from(guideAudios)
    .innerJoin(guides, eq(guides.id, guideAudios.guideId))
    .where(inArray(guides.placeId, unique))
    .orderBy(asc(guides.placeId), asc(guides.language), asc(guideAudios.variant));

  return buildTripAudioManifest(stopPlaceIds, rows);
}
