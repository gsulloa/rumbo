import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { guideAudios, guides } from "@/db/schema";
import { flattenTrip } from "@/lib/route-tree";
import { buildTripAudioManifest, type TripAudioManifest } from "@/lib/offline-set";
import type { TripDetail } from "@/server/trips";

// `userId` siempre viene de `requireUser()`; `trip` viene de getTripDetail(userId, …).
export async function getTripAudioManifest(
  userId: string,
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
    .where(and(eq(guides.userId, userId), inArray(guides.placeId, unique)))
    .orderBy(asc(guides.placeId), asc(guides.language), asc(guideAudios.variant));

  return buildTripAudioManifest(stopPlaceIds, rows);
}
