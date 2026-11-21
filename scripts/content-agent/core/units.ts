import { z } from "zod";
import { routeBriefSchema, type RouteBrief } from "../../../src/lib/route-requests.ts";
import type { QueuePlace, QueueRequest } from "../../content-worker/core/types.ts";

export type QueueOutput = {
  requests: (QueueRequest & { guideId: string | null })[];
  gaps: { placesWithoutGuide: QueuePlace[] } | null;
};
export type PlaceUnitKind = "guide" | "stops" | "backfill";
export type UnitKind = PlaceUnitKind | "route";
export type PlaceCandidate = {
  kind: PlaceUnitKind;
  requestId: string | null; // null en backfill
  placeSlug: string;
  note: string | null;
};
export type RouteCandidate = {
  kind: "route";
  requestId: string;
  placeSlug: null;
  note: string;
  brief: RouteBrief;
  startPlaceSlug: string | null;
};
export type Candidate = PlaceCandidate | RouteCandidate;
export type AgentUnit = Candidate & { unitId: string }; // "u1", "u2", ...
export type PlaceAgentUnit = PlaceCandidate & { unitId: string };

/**
 * Prioridad: solicitudes guide (orden de la cola), luego stops, luego hasta `maxRoutes` solicitudes
 * route, luego placesWithoutGuide. Ignora solicitudes "audio". Dedupe por placeSlug entre las unidades
 * de lugar (gana la primera); las rutas no deduplican. Sin límite: el límite lo aplica el runner al
 * reclamar.
 */
export function orderCandidates(queue: QueueOutput, opts: { maxRoutes: number }): Candidate[] {
  const out: Candidate[] = [];
  const seen = new Set<string>();
  const push = (c: PlaceCandidate) => {
    if (seen.has(c.placeSlug)) return;
    seen.add(c.placeSlug);
    out.push(c);
  };
  for (const kind of ["guide", "stops"] as const) {
    for (const r of queue.requests) {
      if (r.kind !== kind || !r.place) continue;
      push({ kind, requestId: r.id, placeSlug: r.place.slug, note: r.note });
    }
  }
  let routes = 0;
  for (const r of queue.requests) {
    if (routes >= opts.maxRoutes) break;
    if (r.kind !== "route" || !r.brief || r.note === null) continue;
    out.push({
      kind: "route",
      requestId: r.id,
      placeSlug: null,
      note: r.note,
      brief: r.brief,
      startPlaceSlug: r.place?.slug ?? null,
    });
    routes += 1;
  }
  for (const p of queue.gaps?.placesWithoutGuide ?? []) {
    push({ kind: "backfill", requestId: null, placeSlug: p.slug, note: null });
  }
  return out;
}

const queueSchema = z.object({
  requests: z.array(
    z
      .object({
        id: z.uuid(),
        kind: z.enum(["guide", "stops", "audio", "route"]),
        note: z.string().nullable(),
        place: z.object({ slug: z.string().min(1) }).nullable(),
        brief: routeBriefSchema.nullable().optional(),
      })
      .superRefine((r, ctx) => {
        if (r.kind === "route") {
          if (!r.brief) ctx.addIssue({ code: "custom", path: ["brief"], message: "route exige brief" });
          if (r.note === null) ctx.addIssue({ code: "custom", path: ["note"], message: "route exige note" });
        } else if (!r.place) {
          ctx.addIssue({ code: "custom", path: ["place"], message: "falta place" });
        }
      }),
  ),
  gaps: z
    .object({ placesWithoutGuide: z.array(z.object({ slug: z.string().min(1) })) })
    .nullable()
    .optional(),
});

/** zod mínimo para no confiar a ciegas en la salida de `queue`. */
export function parseQueueOutput(raw: unknown): QueueOutput {
  const parsed = queueSchema.safeParse(raw);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .slice(0, 3)
      .map((i) => `${i.path.join(".") || "(raíz)"}: ${i.message}`)
      .join("; ");
    throw new Error(`La salida de queue no tiene la forma esperada: ${detail}`);
  }
  return {
    requests: parsed.data.requests as unknown as QueueOutput["requests"],
    gaps: (parsed.data.gaps ?? null) as unknown as QueueOutput["gaps"],
  };
}

function expectText(u: AgentUnit): string {
  switch (u.kind) {
    case "guide":
      return `exactamente 1 guía general: guides/${u.placeSlug}-es.json (sin stop); si ya existe una guía general, amplíala partiendo de su asContent en placeFile y sube contentVersion en 1`;
    case "stops":
      return `3 o más puntos internos (5–8 en sitios grandes) que cubran el recorrido completo: guides/${u.placeSlug}-<punto>-es.json, con stop.order únicos, contiguos y posteriores a los ya existentes en placeFile`;
    case "backfill":
      return `exactamente 1 guía general nueva: guides/${u.placeSlug}-es.json`;
    case "route":
      return `una ruta curada en routes/${u.unitId}/route.json con 4–12 paradas (items solo { "place": "<slug>" }), y por cada lugar NUEVO routes/${u.unitId}/places/<slug>/place.json + guide.es.json; los lugares del catálogo se referencian por slug sin copiarlos. Escribe cada archivo con apply_patch (uno por llamada), sin scripts`;
  }
}

/** Contenido de queue.json para el agente (sin requestId). */
export function agentQueueJson(units: AgentUnit[], opts: { date: string; maxGuides: number }) {
  return {
    date: opts.date,
    maxGuides: opts.maxGuides,
    units: units.map((u) =>
      u.kind === "route"
        ? {
            unitId: u.unitId,
            kind: u.kind,
            note: u.note,
            brief: u.brief,
            startPlaceSlug: u.startPlaceSlug,
            catalogFile: `catalog/${u.unitId}.json`,
            outDir: `routes/${u.unitId}/`,
            expect: expectText(u),
          }
        : {
            unitId: u.unitId,
            kind: u.kind,
            placeSlug: u.placeSlug,
            note: u.note,
            placeFile: `places/${u.placeSlug}.json`,
            expect: expectText(u),
          },
    ),
  };
}
