// Lógica pura de las solicitudes de contenido (#67): etiquetas, cursor y búsqueda de abiertas.
// route (#84): ruta curada nueva, sin lugar obligatorio.
// Sin imports de DB ni de React (lo cargan los tests con `node --test`).
import { z } from "zod";

export type PlaceRequestKind = "guide" | "stops" | "audio";
export type RequestKind = PlaceRequestKind | "route";
export type RequestStatus = "pending" | "in_progress" | "done" | "failed";
export type OpenRequest = {
  id: string;
  kind: PlaceRequestKind;
  guideId: string | null;
  status: RequestStatus;
  /** true si la abrió el usuario actual; false si fue otra persona (no se expone quién). */
  mine: boolean;
};

export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  pending: "Pendiente",
  in_progress: "En proceso",
  done: "Lista",
  failed: "Falló",
};
export const REQUEST_KIND_LABEL: Record<RequestKind, string> = {
  guide: "Guía",
  stops: "Puntos internos",
  audio: "Audio",
  route: "Ruta",
};

/** Solicitud abierta (pending/in_progress) del tipo dado; para audio, de esa guía. */
export function openRequestFor(
  open: readonly OpenRequest[],
  kind: PlaceRequestKind,
  guideId?: string | null,
): OpenRequest | null {
  return (
    open.find(
      (r) =>
        r.kind === kind &&
        (r.status === "pending" || r.status === "in_progress") &&
        (kind !== "audio" || r.guideId === guideId),
    ) ?? null
  );
}

/** true si la guía tiene un audio `long` al día (content_version >= el de la guía). */
export function hasCurrentLongAudio(guide: {
  contentVersion: number;
  audios: { variant: string; contentVersion?: number }[];
}): boolean {
  return guide.audios.some(
    (a) => a.variant === "long" && (a.contentVersion ?? 0) >= guide.contentVersion,
  );
}

/**
 * Cursor `<createdAt>_<uuid>`. `createdAt` es el texto UTC con precisión de µs que
 * devuelve Postgres (`YYYY-MM-DDTHH:MI:SS.USZ`), para que la comparación keyset sea exacta.
 */
export function encodeRequestCursor(createdAtMicros: string, id: string): string {
  return `${createdAtMicros}_${id}`;
}

const microsSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
const uuidSchema = z.uuid();

/** null si falta o es inválido (timestamp UTC con µs + uuid). */
export function decodeRequestCursor(raw: unknown): { createdAt: string; id: string } | null {
  if (typeof raw !== "string") return null;
  const cut = raw.lastIndexOf("_");
  if (cut <= 0) return null;
  const ts = microsSchema.safeParse(raw.slice(0, cut));
  const id = uuidSchema.safeParse(raw.slice(cut + 1));
  if (!ts.success || !id.success) return null;
  if (Number.isNaN(new Date(ts.data).getTime())) return null;
  return { createdAt: ts.data, id: id.data };
}

export type PlaceRequestState = {
  placeId: string;
  /** Guía general (stopPosition null) o null. */
  guideId: string | null;
  /** true si hay guía general sin audio `long` al día. */
  needsAudio: boolean;
  hasStops: boolean;
  openRequests: OpenRequest[];
};
export type RequestOption =
  | { kind: "guide" | "stops"; label: string; open: OpenRequest | null }
  | { kind: "audio"; guideId: string; label: string; open: OpenRequest | null };

/** Solicitudes que se ofrecen desde la hoja del mapa (mismas reglas que la ficha, sin audio por punto). */
export function mapRequestOptions(s: PlaceRequestState): RequestOption[] {
  if (s.guideId === null) {
    if (s.hasStops) return [];
    return [
      { kind: "guide", label: "Solicitar guía", open: openRequestFor(s.openRequests, "guide") },
    ];
  }
  const out: RequestOption[] = [];
  if (s.needsAudio) {
    out.push({
      kind: "audio",
      guideId: s.guideId,
      label: "Solicitar audio",
      open: openRequestFor(s.openRequests, "audio", s.guideId),
    });
  }
  out.push({
    kind: "guide",
    label: "Solicitar ampliar la guía",
    open: openRequestFor(s.openRequests, "guide"),
  });
  if (!s.hasStops) {
    out.push({
      kind: "stops",
      label: "Solicitar puntos internos",
      open: openRequestFor(s.openRequests, "stops"),
    });
  }
  return out;
}
