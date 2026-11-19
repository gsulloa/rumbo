"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { matchOsmPlaces } from "@/app/actions/osm-places";
import { Button } from "@/components/ui/button";
import type { MapMarker } from "@/lib/map-types";
import { osmPoiKey } from "@/lib/overpass";
import type { OsmPlaceMatch } from "@/server/places";
import { OsmPoiSheet } from "./osm-poi-sheet";
import type { ExploreLayer } from "./types";
import { useOsmPois } from "./use-osm-pois";

// Contrato (ver types.ts): hook llamado en cada render; `markers` con referencia estable;
// `sheet` es el contenido de la hoja para `selectedId`; datos con `view` sólo si `active`,
// sin polling; «Agregar al viaje» con `useTripDraft()`. Cambios al contrato: comentar en #2.

const EMPTY_MARKERS: MapMarker[] = [];

/** RB-12 (#15): POIs de Overpass (`external`), sólo a zoom >= 15. */
export const useOsmLayer: ExploreLayer = ({ view, active, selectedId }) => {
  const { pois, status, truncated, fetchedKeys, errorKind, retry } = useOsmPois({ view, active });
  const [matches, setMatches] = useState<Record<string, OsmPlaceMatch>>({});
  const checkedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!active) return;
    const refs = pois
      .filter((p) => !checkedRef.current.has(osmPoiKey(p.osmType, p.osmId)))
      .slice(0, 500);
    if (refs.length === 0) return;
    const keys = refs.map((p) => osmPoiKey(p.osmType, p.osmId));
    for (const k of keys) checkedRef.current.add(k);
    let cancelled = false;
    void matchOsmPlaces(refs.map(({ osmType, osmId }) => ({ osmType, osmId }))).then((r) => {
      if (cancelled) {
        for (const k of keys) checkedRef.current.delete(k);
        return;
      }
      if (!r.ok) {
        for (const k of keys) checkedRef.current.delete(k);
        return;
      }
      setMatches((m) => ({
        ...m,
        ...Object.fromEntries(r.matches.map((x) => [osmPoiKey(x.osmType, x.osmId), x])),
      }));
    });
    return () => {
      cancelled = true;
    };
    // fetchedKeys: dispara una consulta por lote de POIs nuevos.
  }, [active, fetchedKeys, pois]);

  const markers = useMemo<MapMarker[]>(
    () =>
      active
        ? pois.map((p) => {
            const key = osmPoiKey(p.osmType, p.osmId);
            return {
              id: key,
              lat: p.lat,
              lng: p.lng,
              label: p.name,
              state: key === selectedId ? "selected" : matches[key] ? "pending" : "external",
            };
          })
        : EMPTY_MARKERS,
    [active, pois, matches, selectedId],
  );

  const selected = selectedId
    ? pois.find((p) => osmPoiKey(p.osmType, p.osmId) === selectedId)
    : undefined;
  const sheet =
    active && selected && selectedId ? (
      <OsmPoiSheet
        poi={selected}
        match={matches[selectedId] ?? null}
        onAdded={(place) => setMatches((m) => ({ ...m, [selectedId]: place }))}
      />
    ) : null;

  let message: string | null = null;
  if (active) {
    if (status === "zoom" || status === "too-large") message = "Acerca el mapa (zoom 15 o más) para ver lugares de OpenStreetMap.";
    else if (status === "loading") message = "Buscando lugares…";
    else if (status === "busy") message = "Overpass está ocupado. Intenta de nuevo en un momento.";
    else if (status === "error")
      message =
        errorKind === "network"
          ? "No se pudo conectar con Overpass (OpenStreetMap). Puede estar caído o bloqueando tu red."
          : "Overpass devolvió un error. No se pudieron cargar los lugares de OpenStreetMap.";
    else if (status === "ready" && truncated)
      message = "Hay muchos lugares aquí; acerca el mapa para ver más.";
    else if (status === "ready" && pois.length === 0)
      message = "No hay lugares de interés en esta zona.";
  }
  const overlay: ReactNode = message ? (
    <div className="flex flex-col items-start gap-1">
      <p role="status" className="w-fit rounded-md bg-background/90 px-2 py-1 text-xs shadow-sm">
        {message}
      </p>
      {status === "error" || status === "busy" ? (
        <Button size="xs" variant="outline" onClick={retry}>
          Reintentar
        </Button>
      ) : null}
    </div>
  ) : null;

  return { markers, sheet, overlay };
};
