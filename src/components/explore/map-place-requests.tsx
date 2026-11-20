"use client";

import { useEffect, useState, type ReactNode } from "react";
import { getPlaceRequestStateAction } from "@/app/actions/content-requests";
import { RequestContentButton } from "@/components/places/request-content-button";
import { mapRequestOptions, type PlaceRequestState } from "@/lib/content-requests";

export function MapPlaceRequests({ state }: { state: PlaceRequestState }): ReactNode {
  const [created, setCreated] = useState<Set<string>>(new Set());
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
export function PlaceRequestsLoader({ placeId }: { placeId: string }): ReactNode {
  const [s, setS] = useState<LoaderState>({ kind: "loading" });

  useEffect(() => {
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
  }, [placeId]);

  if (s.kind === "loading") {
    return <p className="text-sm text-muted-foreground">Cargando solicitudes…</p>;
  }
  if (s.kind === "error") {
    return <p className="text-sm text-muted-foreground">No se pudieron cargar las solicitudes.</p>;
  }
  return s.state ? <MapPlaceRequests state={s.state} /> : null;
}
