"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { listGuidedPlacesAction, type GuidedPlaceMarker } from "@/app/actions/guides";
import { Button } from "@/components/ui/button";
import type { MapMarker } from "@/lib/map-types";
import { GuidesSheet } from "./guides-sheet";
import { EMPTY_LAYER_RESULT, type ExploreLayer } from "./types";

// Contrato (ver types.ts): hook llamado en cada render; `markers` con referencia estable;
// `sheet` es el contenido de la hoja para `selectedId`; datos con `view` sólo si `active`,
// sin polling; «Agregar al viaje» con `useTripDraft()`. Cambios al contrato: comentar en #2.

/**
 * Lugares con audioguía. Se piden una sola vez (tope 500) al activar la capa; el detalle
 * de cada lugar se pide al seleccionarlo (ver GuidesSheet).
 */
export const useGuidesLayer: ExploreLayer = ({ active, selectedId }) => {
  const [state, setState] = useState<
    { kind: "idle" | "error" } | { kind: "ready"; places: GuidedPlaceMarker[] }
  >({ kind: "idle" });
  const [nonce, setNonce] = useState(0);
  // Al reactivar la capa tras un error, el efecto relanza la consulta: vuelve a «Cargando» en vez de dejar el error visible.
  const [prevActive, setPrevActive] = useState(active);
  if (active !== prevActive) {
    setPrevActive(active);
    if (active && state.kind === "error") setState({ kind: "idle" });
  }
  const requestedRef = useRef(false);

  useEffect(() => {
    if (!active || requestedRef.current) return;
    requestedRef.current = true;
    listGuidedPlacesAction()
      .then((rows) => {
        setState({ kind: "ready", places: rows });
        if (rows.length >= 500) {
          toast.info("Se muestran los primeros 500 lugares con audioguía.");
        }
      })
      .catch(() => {
        requestedRef.current = false;
        setState({ kind: "error" });
      });
  }, [active, nonce]);

  const retry = () => {
    requestedRef.current = false;
    setState({ kind: "idle" });
    setNonce((n) => n + 1);
  };

  const places = state.kind === "ready" ? state.places : null;

  const markers = useMemo<MapMarker[]>(
    () =>
      (places ?? []).map((p) => ({
        id: p.id,
        lat: p.lat,
        lng: p.lng,
        label: p.name,
        state: p.id === selectedId ? "selected" : p.visited ? "visited" : "pending",
      })),
    [places, selectedId],
  );

  const selected = useMemo(
    () => places?.find((p) => p.id === selectedId) ?? null,
    [places, selectedId],
  );

  if (!active) return EMPTY_LAYER_RESULT;

  const pill = "w-fit rounded-md bg-background/90 px-2 py-1 text-xs shadow-sm";
  let overlay: ReactNode = null;
  if (state.kind === "idle") {
    overlay = (
      <p role="status" className={pill}>
        Cargando tus audioguías…
      </p>
    );
  } else if (state.kind === "error") {
    overlay = (
      <div className="flex flex-col items-start gap-1">
        <p role="status" className={pill}>
          No se pudieron cargar tus audioguías.
        </p>
        <Button size="xs" variant="outline" onClick={retry}>
          Reintentar
        </Button>
      </div>
    );
  } else if (places && places.length === 0) {
    overlay = (
      <div className="flex flex-col items-start gap-1">
        <p role="status" className={pill}>
          Aún no importaste audioguías: ejecuta{" "}
          <code className="font-mono">pnpm content-import --email &lt;tu-email&gt; --commit</code>.
        </p>
        <Link href="/mapa?modo=todo" className={`${pill} underline`}>
          O explora lugares de OpenStreetMap
        </Link>
      </div>
    );
  }

  return {
    markers,
    sheet: selected ? <GuidesSheet key={selected.id} place={selected} /> : null,
    overlay,
  };
};
