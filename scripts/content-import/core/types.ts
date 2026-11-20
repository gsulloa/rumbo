// Tipos compartidos del CLI de importación. Solo tipos: sin código de runtime.
import type { PlaceContent } from "../../../src/lib/content/place-content.ts";
import type { GuideContent } from "../../../src/lib/content/guide-content.ts";
import type { RouteContent } from "../../../src/lib/content/route-content.ts";
import type {
  AudioVariant,
  OsmType,
  PlaceOrigin,
  PlacePhoto,
  PlaceSource,
} from "../../../src/db/schema.ts";

export type ItemRef = { place: string } | { route: string };

export type DbPlace = {
  id: string;
  slug: string;
  name: string;
  summary: string | null;
  lat: number;
  lng: number;
  address: string | null;
  city: string | null;
  country: string | null;
  categories: string[];
  sources: PlaceSource[];
  photos: PlacePhoto[];
  estimatedVisitMinutes: number;
  origin: PlaceOrigin;
  osmType: OsmType | null;
  osmId: number | null;
  wikidataId: string | null;
};
export type DbGuide = {
  id: string;
  slug: string;
  placeId: string;
  language: string;
  title: string;
  summary: string;
  body: string;
  scriptLong: string;
  scriptShort: string | null;
  sources: PlaceSource[];
  contentVersion: number;
  contentHash: string;
  stopPosition: number | null;
};
export type DbAudio = { guideId: string; variant: AudioVariant; sha256: string; url: string };
export type DbRoute = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  items: ItemRef[];
};
export type DbSnapshot = {
  places: DbPlace[];
  guides: DbGuide[];
  audios: DbAudio[];
  routes: DbRoute[];
};

export type LocalAudio = {
  guideSlug: string;
  variant: AudioVariant;
  path: string;
  exists: boolean;
  sha256: string | null;
  bytes: number | null;
};

export type LoadedContent = {
  places: PlaceContent[];
  guides: GuideContent[];
  routes: RouteContent[];
  guideHashes: Map<string, string>;
  audio: LocalAudio[];
};

/** Valores de columnas que escribe el import (sin id/userId/timestamps). */
export type PlaceValues = Omit<DbPlace, "id">;
export type GuideValues = Omit<DbGuide, "id" | "placeId"> & { placeSlug: string };
export type RouteValues = {
  slug: string;
  name: string;
  description: string | null;
  items: ItemRef[];
};

export type PlaceAction = "create" | "update" | "adopt" | "unchanged" | "invalid";
export type GuideAction = "create" | "update" | "unchanged" | "stale" | "invalid";
export type RouteAction = "create" | "update" | "unchanged" | "invalid";
export type AudioAction = "upload" | "reuse" | "missing";

export type AudioStep = {
  variant: AudioVariant;
  action: AudioAction;
  path: string;
  sha256: string | null;
  bytes: number | null;
  pathname: string | null;
};
export type PlaceStep = {
  kind: "place";
  slug: string;
  action: PlaceAction;
  existingId: string | null;
  changed: string[];
  values: PlaceValues;
  error: string | null;
};
export type GuideStep = {
  kind: "guide";
  slug: string;
  action: GuideAction;
  existingId: string | null;
  existingPlaceId: string | null;
  changed: string[];
  values: GuideValues;
  audio: AudioStep[];
  error: string | null;
  forced: boolean;
};
export type RouteStep = {
  kind: "route";
  slug: string;
  action: RouteAction;
  existingId: string | null;
  changed: string[];
  values: RouteValues;
  error: string | null;
};
export type Orphans = { places: string[]; guides: string[]; routes: string[] };
export type ImportPlan = {
  places: PlaceStep[];
  guides: GuideStep[];
  routes: RouteStep[];
  orphans: Orphans | null;
  blocking: boolean;
};
export type PlanOptions = {
  force: boolean;
  skipAudio: boolean;
  skipRoutes: boolean;
  only: string | null;
};
