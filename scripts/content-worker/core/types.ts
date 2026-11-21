// Tipos compartidos del worker de contenido. Solo tipos: sin código de runtime.
import type { AudioVariant } from "../../../src/db/schema.ts";
import type { RouteBrief } from "../../../src/lib/route-requests.ts";

export type CatalogPlace = {
  slug: string;
  name: string;
  summary: string | null;
  city: string | null;
  country: string | null;
  lat: number;
  lng: number;
  categories: string[];
  origin: "curated" | "osm" | "wikipedia";
  estimatedVisitMinutes: number;
  wikidataId: string | null;
  osm: { type: "node" | "way" | "relation"; id: number } | null;
  hasGuide: boolean;
  hasAudio: boolean;
  stops: number;
};
export type CatalogRoute = { slug: string; name: string; description: string | null; places: string[] };
export type CatalogView = {
  bbox: [number, number, number, number];
  places: CatalogPlace[];
  routes: CatalogRoute[];
  truncated: boolean;
};

export type RequestKind = "guide" | "stops" | "audio" | "route";
export type RequestStatus = "pending" | "in_progress" | "done" | "failed";

export type QueuePlace = {
  slug: string;
  name: string;
  city: string | null;
  country: string | null;
  lat: number;
  lng: number;
  origin: "curated" | "osm" | "wikipedia";
  categories: string[];
  wikidataId: string | null;
  osm: { type: "node" | "way" | "relation"; id: number } | null;
};

export type QueueRequest = {
  id: string;
  kind: RequestKind;
  status: RequestStatus;
  note: string | null;
  createdAt: string; // ISO
  claimedAt: string | null; // ISO
  /** null en solicitudes `route` sin lugar de partida. */
  place: QueuePlace | null;
  /** Parámetros de la solicitud `route`; null en el resto. */
  brief: RouteBrief | null;
  guide: {
    slug: string;
    title: string;
    stopPosition: number | null;
    contentVersion: number;
  } | null;
};

export type GuideAudioRow = {
  guideId: string;
  guideSlug: string;
  placeSlug: string;
  placeName: string;
  title: string;
  stopPosition: number | null;
  contentVersion: number;
  contentHash: string;
  scriptLong: string;
  scriptShort: string | null;
  audios: { variant: AudioVariant; contentVersion: number; sha256: string; url: string }[];
};

export type AudioJob = {
  guideId: string;
  guideSlug: string;
  placeSlug: string;
  title: string;
  variant: AudioVariant;
  text: string;
  words: number;
  contentVersion: number;
  contentHash: string;
  existing: { sha256: string; url: string } | null;
};
