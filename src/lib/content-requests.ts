// Lógica pura de las solicitudes de contenido (#67): etiquetas, cursor y búsqueda de abiertas.
// Sin imports de DB ni de React (lo cargan los tests con `node --test`).
import { z } from "zod";

export type RequestKind = "guide" | "stops" | "audio";
export type RequestStatus = "pending" | "in_progress" | "done" | "failed";
export type OpenRequest = {
  id: string;
  kind: RequestKind;
  guideId: string | null;
  status: RequestStatus;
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
};

/** Solicitud abierta (pending/in_progress) del tipo dado; para audio, de esa guía. */
export function openRequestFor(
  open: readonly OpenRequest[],
  kind: RequestKind,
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

/** Cursor `<createdAt ISO>_<uuid>`. */
export function encodeRequestCursor(createdAt: Date, id: string): string {
  return `${createdAt.toISOString()}_${id}`;
}

const isoSchema = z.iso.datetime({ offset: true });
const uuidSchema = z.uuid();

/** null si falta o es inválido (ISO 8601 con zona + uuid). */
export function decodeRequestCursor(raw: unknown): { createdAt: Date; id: string } | null {
  if (typeof raw !== "string") return null;
  const cut = raw.lastIndexOf("_");
  if (cut <= 0) return null;
  const iso = isoSchema.safeParse(raw.slice(0, cut));
  const id = uuidSchema.safeParse(raw.slice(cut + 1));
  if (!iso.success || !id.success) return null;
  const createdAt = new Date(iso.data);
  if (Number.isNaN(createdAt.getTime())) return null;
  return { createdAt, id: id.data };
}
