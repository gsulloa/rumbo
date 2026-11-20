import "server-only";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { guideAudios, guides, trips, type AudioVariant } from "@/db/schema";
import { getTripDetail, type TripDetail } from "@/server/trips";
import { listVisits, type RunVisit } from "@/server/visits";

// `userId` siempre viene de `requireUser()`. Las guías son catálogo común; los `placeIds` salen de
// getTripDetail(userId, …), que ya valida el viaje por usuario.

export type RunGuide = {
  guideId: string;
  title: string;
  variant: AudioVariant;
  url: string;
  durationSeconds: number;
  transcript: string;
};
export type TripRunData = {
  trip: TripDetail;
  currentPlaceId: string | null;
  visits: RunVisit[];
  guides: Record<string, RunGuide>;
  /** Epoch ms de la lectura; TripRunView refresca si los datos están viejos. */
  fetchedAt: number;
};

export async function getTripRun(userId: string, tripId: string): Promise<TripRunData | null> {
  if (!z.uuid().safeParse(tripId).success) return null;
  const db = getDb();
  const [trip, currentRows, visitList] = await Promise.all([
    getTripDetail(userId, tripId),
    db
      .select({ currentPlaceId: trips.currentPlaceId })
      .from(trips)
      .where(and(eq(trips.id, tripId), eq(trips.userId, userId)))
      .limit(1),
    listVisits(userId, { tripId }),
  ]);
  if (!trip || !currentRows[0]) return null;

  const placeIds = trip.places.filter((p) => p.hasGuide).map((p) => p.id);
  const guideMap: Record<string, RunGuide> = {};
  if (placeIds.length > 0) {
    const rows = await db.query.guides.findMany({
      where: and(inArray(guides.placeId, placeIds), isNull(guides.stopPosition)),
      columns: {
        id: true,
        placeId: true,
        language: true,
        title: true,
        scriptLong: true,
        scriptShort: true,
      },
      orderBy: [asc(guides.placeId), asc(guides.language)],
      with: {
        audios: {
          columns: { variant: true, url: true, durationSeconds: true },
          orderBy: [asc(guideAudios.variant)],
        },
      },
    });
    const byPlace = new Map<string, typeof rows>();
    for (const g of rows) {
      const list = byPlace.get(g.placeId) ?? [];
      list.push(g);
      byPlace.set(g.placeId, list);
    }
    for (const [placeId, list] of byPlace) {
      const g = list.find((x) => x.language === "es") ?? list[0];
      const audio =
        g.audios.find((a) => a.variant === "long") ?? g.audios.find((a) => a.variant === "short");
      if (!audio) continue;
      guideMap[placeId] = {
        guideId: g.id,
        title: g.title,
        variant: audio.variant,
        url: audio.url,
        durationSeconds: audio.durationSeconds,
        transcript:
          audio.variant === "short" ? (g.scriptShort ?? g.scriptLong) : g.scriptLong,
      };
    }
  }
  // Corre tras requireUser() (connection()): marca de frescura para TripRunView.
  return {
    trip,
    currentPlaceId: currentRows[0].currentPlaceId,
    visits: visitList,
    guides: guideMap,
    fetchedAt: Date.now(),
  };
}
