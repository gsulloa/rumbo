import { z } from "zod";
import type { QueuePlace, QueueRequest } from "../../content-worker/core/types.ts";

export type QueueOutput = {
  requests: (QueueRequest & { guideId: string | null })[];
  gaps: { placesWithoutGuide: QueuePlace[] } | null;
};
export type UnitKind = "guide" | "stops" | "backfill";
export type Candidate = {
  kind: UnitKind;
  requestId: string | null; // null en backfill
  placeSlug: string;
  note: string | null;
};
export type AgentUnit = Candidate & { unitId: string }; // "u1", "u2", ...

/**
 * Prioridad: solicitudes guide (orden de la cola), luego stops, luego placesWithoutGuide.
 * Ignora solicitudes "audio". Dedupe por placeSlug (gana la primera). Sin límite: el límite lo
 * aplica el runner al reclamar.
 */
export function orderCandidates(queue: QueueOutput): Candidate[] {
  const out: Candidate[] = [];
  const seen = new Set<string>();
  const push = (c: Candidate) => {
    if (seen.has(c.placeSlug)) return;
    seen.add(c.placeSlug);
    out.push(c);
  };
  for (const kind of ["guide", "stops"] as const) {
    for (const r of queue.requests) {
      if (r.kind !== kind) continue;
      push({ kind, requestId: r.id, placeSlug: r.place.slug, note: r.note });
    }
  }
  for (const p of queue.gaps?.placesWithoutGuide ?? []) {
    push({ kind: "backfill", requestId: null, placeSlug: p.slug, note: null });
  }
  return out;
}

const queueSchema = z.object({
  requests: z.array(
    z.object({
      id: z.uuid(),
      kind: z.enum(["guide", "stops", "audio", "route"]),
      note: z.string().nullable(),
      place: z.object({ slug: z.string().min(1) }),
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

function expectText(kind: UnitKind, slug: string): string {
  switch (kind) {
    case "guide":
      return `exactamente 1 guía general: guides/${slug}-es.json (sin stop); si ya existe una guía general, amplíala partiendo de su asContent en placeFile y sube contentVersion en 1`;
    case "stops":
      return `3 o más puntos internos (5–8 en sitios grandes) que cubran el recorrido completo: guides/${slug}-<punto>-es.json, con stop.order únicos, contiguos y posteriores a los ya existentes en placeFile`;
    case "backfill":
      return `exactamente 1 guía general nueva: guides/${slug}-es.json`;
  }
}

/** Contenido de queue.json para el agente (sin requestId). */
export function agentQueueJson(units: AgentUnit[], opts: { date: string; maxGuides: number }) {
  return {
    date: opts.date,
    maxGuides: opts.maxGuides,
    units: units.map((u) => ({
      unitId: u.unitId,
      kind: u.kind,
      placeSlug: u.placeSlug,
      note: u.note,
      placeFile: `places/${u.placeSlug}.json`,
      expect: expectText(u.kind, u.placeSlug),
    })),
  };
}
