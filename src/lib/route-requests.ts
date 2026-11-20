// Solicitudes de ruta curada (#84): parámetros, límites y formato. Puro (lo usan app, worker y tests).
import { z } from "zod";
import { haversineMeters } from "./geo.ts";

export const MAX_OPEN_ROUTE_REQUESTS = 3;
export const ROUTE_NOTE_MIN = 10;
export const ROUTE_NOTE_MAX = 500;
export const ROUTE_THEME_MAX = 80;
export type RouteMode = "walk" | "car";
export type RouteDuration = 120 | 240 | 480;
export type BriefBbox = [west: number, south: number, east: number, north: number];
export const ROUTE_DURATIONS: readonly RouteDuration[] = [120, 240, 480];
export const ROUTE_DURATION_LABEL: Record<RouteDuration, string> = {
  120: "2 horas",
  240: "Medio día",
  480: "Un día",
};
export const ROUTE_MODE_LABEL: Record<RouteMode, string> = { walk: "A pie", car: "En coche" };

const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);

export const routeAreaSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  center: z.strictObject({ lat, lng }),
  bbox: z
    .tuple([lng, lat, lng, lat])
    .refine(([w, s, e, n]) => w <= e && s <= n, "Zona inválida."),
});

export const routeBriefSchema = z.strictObject({
  area: routeAreaSchema,
  durationMinutes: z.union([z.literal(120), z.literal(240), z.literal(480)]).nullable(),
  mode: z.enum(["walk", "car"]),
  theme: z
    .string()
    .trim()
    .max(ROUTE_THEME_MAX, "La temática admite hasta 80 caracteres.")
    .transform((s) => (s === "" ? null : s))
    .nullable(),
});
export type RouteBrief = z.infer<typeof routeBriefSchema>;

/** Caja de ±km alrededor de un punto: [oeste, sur, este, norte] en grados. */
export function bboxAround(center: { lat: number; lng: number }, km: number): BriefBbox {
  const dLat = km / 111.32;
  const dLng = km / (111.32 * Math.max(Math.cos((center.lat * Math.PI) / 180), 0.01));
  const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
  return [
    clamp(center.lng - dLng, -180, 180),
    clamp(center.lat - dLat, -90, 90),
    clamp(center.lng + dLng, -180, 180),
    clamp(center.lat + dLat, -90, 90),
  ];
}

/** "Un día · A pie · Modernismo" (omite duración y temática si faltan). */
export function formatRouteBrief(b: RouteBrief): string {
  return [
    b.durationMinutes ? ROUTE_DURATION_LABEL[b.durationMinutes] : null,
    ROUTE_MODE_LABEL[b.mode],
    b.theme,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** El brief válido o null (para datos leídos de la DB). */
export function parseRouteBrief(raw: unknown): RouteBrief | null {
  const r = routeBriefSchema.safeParse(raw);
  return r.success ? r.data : null;
}

export const ROUTE_MIN_STOPS = 4;
export const ROUTE_MAX_STOPS = 12;
export const ROUTE_MAX_NEW_PLACES = 5;
/** Velocidad con la que la app estima minutos de una ruta curada pensada para coche. */
export const CAR_ESTIMATE_SPEED_KMH = 30;

const KM_PER_DEG = 111.32;
const SEARCH_SPAN_KM: Record<RouteMode, { min: number; max: number }> = {
  walk: { min: 4, max: 25 },
  car: { min: 40, max: 200 },
};
const LIMITS_KM: Record<RouteMode, { leg: number; total: number }> = {
  walk: { leg: 3, total: 15 },
  car: { leg: 100, total: 400 },
};

function lngPerKm(lat: number): number {
  return 1 / (KM_PER_DEG * Math.max(Math.cos((lat * Math.PI) / 180), 0.01));
}

/** Zona de búsqueda: la de la solicitud, ampliada a un mínimo y recortada a un máximo según el modo. */
export function routeSearchBbox(brief: RouteBrief): BriefBbox {
  const [w, s, e, n] = brief.area.bbox;
  const cLat = (s + n) / 2;
  const cLng = (w + e) / 2;
  const span = SEARCH_SPAN_KM[brief.mode];
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const halfLatKm = clamp(((n - s) * KM_PER_DEG) / 2, span.min / 2, span.max / 2);
  const halfLngKm = clamp(
    ((e - w) * KM_PER_DEG * Math.cos((cLat * Math.PI) / 180)) / 2,
    span.min / 2,
    span.max / 2,
  );
  const dLat = halfLatKm / KM_PER_DEG;
  const dLng = halfLngKm * lngPerKm(cLat);
  return [cLng - dLng, cLat - dLat, cLng + dLng, cLat + dLat];
}

/** Punto dentro de la caja (inclusivo), con un margen opcional en km. */
export function pointInBbox(
  bbox: BriefBbox,
  p: { lat: number; lng: number },
  marginKm = 0,
): boolean {
  const [w, s, e, n] = bbox;
  const dLat = marginKm / KM_PER_DEG;
  const dLng = marginKm * lngPerKm(p.lat);
  return p.lat >= s - dLat && p.lat <= n + dLat && p.lng >= w - dLng && p.lng <= e + dLng;
}

export type RouteStopPoint = { slug: string; lat: number; lng: number };

/** Problemas geográficos de una ruta propuesta (mensajes en español; [] si es válida). */
export function routeGeometryProblems(stops: RouteStopPoint[], brief: RouteBrief): string[] {
  const fmt = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 1 });
  const limits = LIMITS_KM[brief.mode];
  const how = brief.mode === "walk" ? "a pie" : "en coche";
  const bbox = routeSearchBbox(brief);
  const problems: string[] = [];
  for (const st of stops) {
    if (!pointInBbox(bbox, st, 0.5)) {
      problems.push(`La parada '${st.slug}' está fuera de la zona solicitada (${brief.area.name}).`);
    }
  }
  let total = 0;
  for (let i = 1; i < stops.length; i++) {
    const km = haversineMeters(stops[i - 1], stops[i]) / 1000;
    total += km;
    if (km > limits.leg) {
      problems.push(
        `El tramo '${stops[i - 1].slug}' → '${stops[i].slug}' mide ${fmt.format(km)} km (máximo ${limits.leg} km ${how}).`,
      );
    }
  }
  if (total > limits.total) {
    problems.push(
      `El recorrido total mide ${fmt.format(total)} km (máximo ${limits.total} km ${how}).`,
    );
  }
  return problems;
}
