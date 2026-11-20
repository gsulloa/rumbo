"use client";

import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  getPlaceRequestStateAction,
  requestContentAction,
} from "@/app/actions/content-requests";
import { RequestContentButton } from "@/components/places/request-content-button";
import { mapRequestOptions, type PlaceRequestState } from "@/lib/content-requests";

/**
 * Solicita la guía de un lugar recién guardado y avisa con un toast.
 * Devuelve true si quedó una solicitud abierta (nueva o ya existente).
 */
export async function requestGuideAfterSave(
  placeId: string,
  goToRequests: () => void,
): Promise<boolean> {
  const q = await requestContentAction({ kind: "guide", placeId });
  if (!q.ok) {
    toast.error(`Guardado en tu biblioteca, pero no se pudo solicitar la guía: ${q.error}`);
    return false;
  }
  if (q.duplicate) {
    toast.info("Guardado. Ya tenías una solicitud de guía abierta");
  } else {
    toast.success("Guardado y guía solicitada", {
      action: { label: "Ver", onClick: goToRequests },
    });
  }
  return true;
}

/** Estado de un lugar recién guardado (sin guía ni puntos) cuya guía ya se solicitó. */
function freshState(placeId: string): PlaceRequestState {
  return { placeId, guideId: null, needsAudio: false, hasStops: false, openRequests: [] };
}

export function MapPlaceRequests({
  state,
  initialCreated,
}: {
  state: PlaceRequestState;
  initialCreated?: string[];
}): ReactNode {
  const [created, setCreated] = useState<Set<string>>(new Set(initialCreated));
  const options = mapRequestOptions(state);
  if (options.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium">Solicitar contenido</p>
      <div className="flex flex-wrap gap-2">
        {options.map((opt) => {
          const guideId = opt.kind === "audio" ? opt.guideId : "";
          const key = `${opt.kind}:${guideId}`;
          const done = created.has(key);
          const common = {
            placeId: state.placeId,
            label: opt.label,
            open: !!opt.open || done,
            status: opt.open?.status ?? (done ? ("pending" as const) : undefined),
            mine: opt.open?.mine ?? true,
            onCreated: () => setCreated((s) => new Set(s).add(key)),
          };
          return opt.kind === "audio" ? (
            <RequestContentButton key={key} kind="audio" guideId={opt.guideId} {...common} />
          ) : (
            <RequestContentButton key={key} kind={opt.kind} withNote {...common} />
          );
        })}
      </div>
    </div>
  );
}

type LoaderState =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "ready"; state: PlaceRequestState | null };

/** Pide el estado de solicitudes una vez por montaje. Montar con `key={placeId}`. */
export function PlaceRequestsLoader({
  placeId,
  guideJustRequested = false,
}: {
  placeId: string;
  /** El lugar se acaba de guardar y su guía ya se solicitó: no hace falta pedir el estado. */
  guideJustRequested?: boolean;
}): ReactNode {
  const [s, setS] = useState<LoaderState>(
    guideJustRequested
      ? { kind: "ready", state: freshState(placeId) }
      : { kind: "loading" },
  );

  useEffect(() => {
    if (guideJustRequested) return;
    let cancelled = false;
    getPlaceRequestStateAction(placeId)
      .then((state) => {
        if (!cancelled) setS({ kind: "ready", state });
      })
      .catch(() => {
        if (!cancelled) setS({ kind: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [placeId, guideJustRequested]);

  if (s.kind === "loading") {
    return <p className="text-sm text-muted-foreground">Cargando solicitudes…</p>;
  }
  if (s.kind === "error") {
    return <p className="text-sm text-muted-foreground">No se pudieron cargar las solicitudes.</p>;
  }
  if (!s.state) return null;
  return (
    <MapPlaceRequests
      state={s.state}
      initialCreated={guideJustRequested ? ["guide:"] : undefined}
    />
  );
}
