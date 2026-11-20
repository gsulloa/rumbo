import { z } from "zod";
import { haversineMeters } from "./geo.ts";
import type { LatLng } from "./map-types.ts";

export type LibraryGuideFilter = "con" | "sin";
export type LibraryStatusFilter = "pendientes" | "visitados";
export type LibraryView = "catalogo";
export type LibraryFilters = {
  view?: LibraryView;
  q?: string;
  guide?: LibraryGuideFilter;
  status?: LibraryStatusFilter;
};

const viewSchema = z.enum(["catalogo"]).optional().catch(undefined);
const guideSchema = z.enum(["con", "sin"]).optional().catch(undefined);
const statusSchema = z.enum(["pendientes", "visitados"]).optional().catch(undefined);

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export function parseLibraryFilters(
  sp: Record<string, string | string[] | undefined>,
): LibraryFilters {
  const q = first(sp.q)?.trim().slice(0, 100);
  return {
    view: viewSchema.parse(first(sp.ver)),
    q: q ? q : undefined,
    guide: guideSchema.parse(first(sp.guia)),
    status: statusSchema.parse(first(sp.estado)),
  };
}

export function libraryHref(f: LibraryFilters, patch: Partial<LibraryFilters>): string {
  const next = { ...f, ...patch };
  const params = new URLSearchParams();
  if (next.view) params.set("ver", next.view);
  if (next.q) params.set("q", next.q);
  if (next.guide) params.set("guia", next.guide);
  if (next.status) params.set("estado", next.status);
  const s = params.toString();
  return s ? `/lugares?${s}` : "/lugares";
}

export function sortByDistance<T extends LatLng>(
  items: readonly T[],
  from: LatLng,
): Array<T & { distanceMeters: number }> {
  return items
    .map((item, index) => ({ item, index, d: haversineMeters(from, item) }))
    .sort((a, b) => a.d - b.d || a.index - b.index)
    .map(({ item, d }) => ({ ...item, distanceMeters: d }));
}

export function formatDistance(meters: number): string {
  if (meters < 1000) {
    const rounded = Math.round(meters / 10) * 10;
    return `${new Intl.NumberFormat("es-CL").format(rounded)} m`;
  }
  const km = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 1 }).format(meters / 1000);
  return `${km} km`;
}

export function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

export function mergeSources(
  ...lists: Array<Array<{ title: string; url: string; license?: string }>>
): Array<{ title: string; url: string; license?: string }> {
  const seen = new Set<string>();
  const out: Array<{ title: string; url: string; license?: string }> = [];
  for (const s of lists.flat()) {
    if (!isHttpsUrl(s.url) || seen.has(s.url)) continue;
    seen.add(s.url);
    out.push(s);
  }
  return out;
}
