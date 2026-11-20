"use server";

import { z } from "zod";
import { requireUser } from "@/server/auth";
import { listPlaces } from "@/server/places";
import type { PlaceRequestState } from "@/lib/content-requests";
import {
  getPlaceDetail,
  pickGuide,
  placeRequestStateFromDetail,
  type GuideAudioInfo,
} from "@/server/guides";

export type GuidedPlaceMarker = {
  id: string;
  slug: string;
  name: string;
  summary: string | null;
  lat: number;
  lng: number;
  visited: boolean;
};

export type GuideSheetData = {
  id: string;
  slug: string;
  name: string;
  summary: string | null;
  lat: number;
  lng: number;
  visited: boolean;
  saved: boolean;
  guide: {
    id: string;
    title: string;
    summary: string;
    scriptLong: string;
    scriptShort: string | null;
    audios: GuideAudioInfo[];
  } | null;
  requests: PlaceRequestState;
};

export async function listGuidedPlacesAction(): Promise<GuidedPlaceMarker[]> {
  const userId = await requireUser();
  const rows = await listPlaces(userId, { withGuide: true, limit: 500 });
  return rows.map((p) => ({
    id: p.id,
    slug: p.slug,
    name: p.name,
    summary: p.summary,
    lat: p.lat,
    lng: p.lng,
    visited: p.visited,
  }));
}

export async function getGuideSheetAction(placeId: unknown): Promise<GuideSheetData | null> {
  const parsed = z.uuid().safeParse(placeId);
  if (!parsed.success) return null;
  const userId = await requireUser();
  const d = await getPlaceDetail(userId, parsed.data);
  if (!d) return null;
  const g = pickGuide(d.guides);
  return {
    id: d.id,
    slug: d.slug,
    name: d.name,
    summary: d.summary,
    lat: d.lat,
    lng: d.lng,
    visited: d.lastVisitAt !== null,
    saved: d.saved,
    guide: g
      ? {
          id: g.id,
          title: g.title,
          summary: g.summary,
          scriptLong: g.scriptLong,
          scriptShort: g.scriptShort,
          audios: g.audios,
        }
      : null,
    requests: placeRequestStateFromDetail(d),
  };
}
