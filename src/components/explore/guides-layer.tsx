"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { listGuidedPlacesAction, type GuidedPlaceMarker } from "@/app/actions/guides";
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
  const [places, setPlaces] = useState<GuidedPlaceMarker[] | null>(null);
  const requestedRef = useRef(false);

  useEffect(() => {
    if (!active || requestedRef.current) return;
    requestedRef.current = true;
    listGuidedPlacesAction()
      .then((rows) => {
        setPlaces(rows);
        if (rows.length >= 500) {
          toast.info("Se muestran los primeros 500 lugares con audioguía.");
        }
        if (rows.length === 0) {
          toast.info(
            "Todavía no tienes lugares con audioguía. Impórtalos o agrégalos desde «Explorar todo».",
          );
        }
      })
      .catch(() => {
        requestedRef.current = false;
        toast.error("No se pudieron cargar tus audioguías.");
      });
  }, [active]);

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
  return { markers, sheet: selected ? <GuidesSheet key={selected.id} place={selected} /> : null };
};
