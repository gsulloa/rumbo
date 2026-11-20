"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { matchOsmPlaces } from "@/app/actions/osm-places";
import { mergeOsmPois, parseBasemapPois } from "@/lib/basemap-pois";
import type { MapMarker } from "@/lib/map-types";
import { OSM_MIN_ZOOM, osmPoiKey, type OsmPoi } from "@/lib/overpass";
import type { OsmPlaceMatch } from "@/server/places";
import { OsmPoiSheet } from "./osm-poi-sheet";
import type { ExploreLayer } from "./types";
import { useOsmPois } from "./use-osm-pois";

// Contrato (ver types.ts): hook llamado en cada render; `markers` con referencia estable;
// `sheet` es el contenido de la hoja para `selectedId`; datos con `view` sólo si `active`,
// sin polling; «Agregar al viaje» con `useTripDraft()`. Cambios al contrato: comentar en #2.

const EMPTY_MARKERS: MapMarker[] = [];
const EMPTY_POIS: OsmPoi[] = [];

/** POIs de los vector tiles de OpenFreeMap (capa `poi`), enriquecidos opcionalmente con Overpass; sólo a zoom >= 15 (#36). */
export const useOsmLayer: ExploreLayer = ({ view, active, selectedId, basemapPois }) => {
  const tile = useMemo(
    () =>
      active && basemapPois && basemapPois.zoom >= OSM_MIN_ZOOM
        ? parseBasemapPois(basemapPois)
        : null,
    [active, basemapPois],
  );
  const extra = useOsmPois({ view, active: active && (view?.zoom ?? 0) >= OSM_MIN_ZOOM });
  const pois = useMemo(
    () => mergeOsmPois(tile?.pois ?? EMPTY_POIS, extra.pois),
    [tile, extra.pois],
  );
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
    // Sin cancelación: las coincidencias se indexan por key, así que aplicar una respuesta de un snapshot anterior es correcto y evita dejar POIs como «external».
    const release = () => {
      for (const k of keys) checkedRef.current.delete(k);
    };
    void matchOsmPlaces(refs.map(({ osmType, osmId }) => ({ osmType, osmId })))
      .then((r) => {
        if (!r.ok) return release();
        setMatches((m) => ({
          ...m,
          ...Object.fromEntries(r.matches.map((x) => [osmPoiKey(x.osmType, x.osmId), x])),
        }));
      })
      .catch(release);
  }, [active, pois]);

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
    if (view && view.zoom < OSM_MIN_ZOOM)
      message = "Acerca el mapa (zoom 15 o más) para ver lugares de OpenStreetMap.";
    else if (!basemapPois || basemapPois.zoom < OSM_MIN_ZOOM) message = "Buscando lugares…";
    else if (!basemapPois.available && pois.length === 0)
      message =
        "No se pudieron cargar los lugares del mapa base (OpenFreeMap). Revisa tu conexión y mueve el mapa para reintentar.";
    else if (tile?.truncated) message = "Hay muchos lugares aquí; acerca el mapa para ver más.";
    else if (pois.length === 0) message = "No hay lugares de interés en esta zona.";
  }
  const overlay: ReactNode = message ? (
    <p role="status" className="w-fit rounded-md bg-background/90 px-2 py-1 text-xs shadow-sm">
      {message}
    </p>
  ) : null;

  return { markers, sheet, overlay };
};
