// Solicitudes de ruta curada (#84): parámetros, límites y formato. Puro (lo usan app, worker y tests).
import { z } from "zod";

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
