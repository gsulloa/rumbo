import { z } from "zod";
import type { AudioVariant } from "./player.ts";

/** Debe coincidir con AUDIO_CACHE de public/sw.js. Nunca renombrar: borraría las descargas. */
export const OFFLINE_AUDIO_CACHE = "rumbo-audio-v1";
export const OFFLINE_REGISTRY_KEY = "rumbo:offline-trips:v1";

export type TripAudioEntry = {
  url: string;
  bytes: number;
  guideId: string;
  variant: AudioVariant;
  placeId: string;
};
export type GuideAudioRow = {
  placeId: string;
  guideId: string;
  language: string;
  /** NULL = guía general; >= 1 = punto interno (#53). */
  stopPosition: number | null;
  variant: AudioVariant;
  url: string;
  bytes: number;
};
export type TripAudioManifest = { entries: TripAudioEntry[]; totalBytes: number };

export function buildTripAudioManifest(
  stopPlaceIds: readonly string[],
  rows: readonly GuideAudioRow[],
  language = "es",
): TripAudioManifest {
  const byPlace = new Map<string, Map<string, GuideAudioRow[]>>();
  for (const row of rows) {
    let guidesMap = byPlace.get(row.placeId);
    if (!guidesMap) {
      guidesMap = new Map();
      byPlace.set(row.placeId, guidesMap);
    }
    const list = guidesMap.get(row.guideId);
    if (list) list.push(row);
    else guidesMap.set(row.guideId, [row]);
  }

  const entries: TripAudioEntry[] = [];
  const seenUrls = new Set<string>();
  const seenPlaces = new Set<string>();
  for (const placeId of stopPlaceIds) {
    if (seenPlaces.has(placeId)) continue;
    seenPlaces.add(placeId);
    const guidesMap = byPlace.get(placeId);
    if (!guidesMap) continue;
    const groups = [...guidesMap.values()];
    const overviews = groups.filter((g) => g[0].stopPosition === null);
    const chosen =
      overviews.find((g) => g[0].language === language) ??
      [...overviews].sort((a, b) => a[0].language.localeCompare(b[0].language))[0];
    // Puntos internos (#53): mismo idioma que la guía general; sin ella, el de `language`
    // o, si no hay, el menor idioma presente.
    const stopGroups = groups.filter((g) => g[0].stopPosition !== null);
    const wanted = chosen?.[0].language ?? language;
    const stopLanguage = stopGroups.some((g) => g[0].language === wanted)
      ? wanted
      : [...stopGroups].sort((a, b) => a[0].language.localeCompare(b[0].language))[0]?.[0].language;
    const stops = stopGroups
      .filter((g) => g[0].language === stopLanguage)
      .sort(
        (a, b) =>
          (a[0].stopPosition ?? 0) - (b[0].stopPosition ?? 0) ||
          a[0].guideId.localeCompare(b[0].guideId),
      );
    for (const group of chosen ? [chosen, ...stops] : stops) {
      const ordered = [
        ...group.filter((r) => r.variant === "long"),
        ...group.filter((r) => r.variant === "short"),
      ];
      for (const r of ordered) {
        if (seenUrls.has(r.url)) continue;
        seenUrls.add(r.url);
        entries.push({
          url: r.url,
          bytes: r.bytes,
          guideId: r.guideId,
          variant: r.variant,
          placeId: r.placeId,
        });
      }
    }
  }
  return { entries, totalBytes: entries.reduce((sum, e) => sum + e.bytes, 0) };
}

export type TripAudioStatus = "none" | "partial" | "complete" | "empty";

export function summarizeTripAudio(
  entries: readonly TripAudioEntry[],
  cachedUrls: ReadonlySet<string>,
): {
  status: TripAudioStatus;
  totalBytes: number;
  missingBytes: number;
  missing: TripAudioEntry[];
  cachedCount: number;
} {
  const totalBytes = entries.reduce((s, e) => s + e.bytes, 0);
  const missing = entries.filter((e) => !cachedUrls.has(e.url));
  const missingBytes = missing.reduce((s, e) => s + e.bytes, 0);
  const cachedCount = entries.length - missing.length;
  let status: TripAudioStatus;
  if (entries.length === 0) status = "empty";
  else if (cachedCount === 0) status = "none";
  else if (missing.length === 0) status = "complete";
  else status = "partial";
  return { status, totalBytes, missingBytes, missing, cachedCount };
}

export type OfflineRegistry = Record<string, string[]>;

const registrySchema = z.record(
  z.string().max(100),
  z.array(z.string().url().max(2000)).max(500),
);

export function parseOfflineRegistry(raw: unknown): OfflineRegistry {
  const parsed = registrySchema.safeParse(raw);
  return parsed.success ? parsed.data : {};
}

export function withTrip(
  reg: OfflineRegistry,
  tripId: string,
  urls: readonly string[],
): OfflineRegistry {
  return { ...reg, [tripId]: [...new Set(urls)] };
}

export function withoutTrip(reg: OfflineRegistry, tripId: string): OfflineRegistry {
  const next: OfflineRegistry = {};
  for (const [id, urls] of Object.entries(reg)) {
    if (id !== tripId) next[id] = [...urls];
  }
  return next;
}

export function urlsToRemove(
  reg: OfflineRegistry,
  tripId: string,
  currentUrls: readonly string[],
): string[] {
  const others = new Set<string>();
  for (const [id, urls] of Object.entries(reg)) {
    if (id === tripId) continue;
    for (const u of urls) others.add(u);
  }
  return [...new Set([...(reg[tripId] ?? []), ...currentUrls])].filter((u) => !others.has(u));
}

export function formatMegabytes(bytes: number): string {
  if (bytes <= 0) return "0 MB";
  if (bytes < 100_000) return "0,1 MB";
  const nf = new Intl.NumberFormat("es-CL", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return `${nf.format(bytes / 1_000_000)} MB`;
}
