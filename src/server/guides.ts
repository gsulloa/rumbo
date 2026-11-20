import "server-only";
import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import {
  contentRequests,
  guideAudios,
  guides,
  places,
  userPlaces,
  visits,
  type AudioVariant,
  type Place,
  type PlaceSource,
} from "@/db/schema";
import { SLUG_REGEX } from "@/lib/content/common";
import {
  hasCurrentLongAudio,
  type OpenRequest,
  type PlaceRequestState,
} from "@/lib/content-requests";
import { splitSiteGuides } from "@/lib/site-stops";

export type GuideAudioInfo = {
  variant: AudioVariant;
  url: string;
  durationSeconds: number;
  /** Opcional: solo lo rellena getPlaceDetail (para saber si el audio está al día). */
  contentVersion?: number;
};
export type GuideDetail = {
  id: string;
  language: string;
  title: string;
  summary: string;
  body: string;
  scriptLong: string;
  scriptShort: string | null;
  sources: PlaceSource[];
  contentVersion: number;
  /** NULL = guía general; >= 1 = punto interno (#53). */
  stopPosition: number | null;
  /** Orden: long primero, luego short. */
  audios: GuideAudioInfo[];
};
export type PlaceDetail = Pick<
  Place,
  | "id"
  | "slug"
  | "name"
  | "summary"
  | "lat"
  | "lng"
  | "address"
  | "city"
  | "country"
  | "categories"
  | "sources"
  | "photos"
  | "estimatedVisitMinutes"
  | "origin"
  | "osmType"
  | "osmId"
> & {
  /** Ordenadas por language asc. */
  guides: GuideDetail[];
  /** Última visita con status 'visited'. */
  lastVisitAt: Date | null;
  /** Solicitudes de contenido abiertas (pending/in_progress) de cualquier usuario para este lugar (#67, #80). */
  openRequests: OpenRequest[];
  /** El lugar está en la biblioteca del usuario. */
  saved: boolean;
};

// `userId` viene de `requireUser()`; el slug/id del cliente solo identifica, nunca autoriza.
// Lugar, guías y audios son catálogo común (sin filtro de usuario); visitas y `saved` filtran por
// user_id. Las solicitudes abiertas de otros se exponen solo como estado (`mine: false`), sin identidad.
export async function getPlaceDetail(
  userId: string,
  slugOrId: string,
): Promise<PlaceDetail | null> {
  const key = slugOrId.trim();
  const isUuid = z.uuid().safeParse(key).success;
  const isSlug = key.length <= 80 && SLUG_REGEX.test(key);
  if (!isUuid && !isSlug) return null;

  const identity =
    isUuid && isSlug
      ? or(eq(places.id, key), eq(places.slug, key))
      : isUuid
        ? eq(places.id, key)
        : eq(places.slug, key);

  const row = await getDb().query.places.findFirst({
    where: identity,
    columns: {
      id: true,
      slug: true,
      name: true,
      summary: true,
      lat: true,
      lng: true,
      address: true,
      city: true,
      country: true,
      categories: true,
      sources: true,
      photos: true,
      estimatedVisitMinutes: true,
      origin: true,
      osmType: true,
      osmId: true,
    },
    with: {
      guides: {
        orderBy: [asc(guides.language)],
        columns: {
          id: true,
          language: true,
          title: true,
          summary: true,
          body: true,
          scriptLong: true,
          scriptShort: true,
          sources: true,
          stopPosition: true,
          contentVersion: true,
        },
        with: {
          audios: {
            columns: { variant: true, url: true, durationSeconds: true, contentVersion: true },
            orderBy: [asc(guideAudios.variant)],
          },
        },
      },
      visits: {
        where: and(eq(visits.userId, userId), eq(visits.status, "visited")),
        orderBy: [desc(visits.visitedAt)],
        limit: 1,
        columns: { visitedAt: true },
      },
      contentRequests: {
        // Las solicitudes route (#84) no son del lugar: el lugar solo es su punto de partida.
        where: and(
          inArray(contentRequests.status, ["pending", "in_progress"]),
          inArray(contentRequests.kind, ["guide", "stops", "audio"]),
        ),
        columns: { id: true, kind: true, guideId: true, status: true, userId: true },
      },
      userPlaces: {
        where: eq(userPlaces.userId, userId),
        columns: { userId: true },
        limit: 1,
      },
    },
  });
  if (!row) return null;

  const { visits: lastVisits, contentRequests: requests, userPlaces: savedRows, ...rest } = row;
  return {
    ...rest,
    lastVisitAt: lastVisits[0]?.visitedAt ?? null,
    // El filtro de la consulta ya excluye route (#84); el tipo de la columna no lo sabe.
    openRequests: requests.flatMap(({ userId: owner, kind, ...r }) =>
      kind === "route" ? [] : [{ ...r, kind, mine: owner === userId }],
    ),
    saved: savedRows.length > 0,
  };
}

export function pickGuide(guideList: GuideDetail[], language = "es"): GuideDetail | null {
  return splitSiteGuides(guideList, language).overview;
}

/** Estado de solicitudes de un lugar a partir de su detalle (sin consultas). */
export function placeRequestStateFromDetail(d: PlaceDetail, language = "es"): PlaceRequestState {
  const { overview, stops } = splitSiteGuides(d.guides, language);
  return {
    placeId: d.id,
    guideId: overview?.id ?? null,
    needsAudio: overview ? !hasCurrentLongAudio(overview) : false,
    hasStops: stops.length > 0,
    openRequests: d.openRequests,
  };
}
