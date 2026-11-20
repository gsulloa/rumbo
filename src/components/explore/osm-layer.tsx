"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { matchOsmPlaces } from "@/app/actions/osm-places";
import {
  BASEMAP_QUERY_MIN_ZOOM,
  EXPLORE_MIN_ZOOM,
  mergeOsmPois,
  parseBasemapPois,
  pickProminent,
} from "@/lib/basemap-pois";
import type { MapMarker } from "@/lib/map-types";
import { OSM_MIN_ZOOM, osmPoiKey, type OsmPoi } from "@/lib/overpass";
import { matchWikiToOsm, wikiLabel, type WikiPlace } from "@/lib/wiki-geosearch";
import type { OsmPlaceMatch } from "@/server/places";
import type { WikipediaPlaceMatch } from "@/server/wikipedia-places";
import { OsmPoiSheet } from "./osm-poi-sheet";
import type { ExploreLayer } from "./types";
import { useOsmPois } from "./use-osm-pois";
import { useWikiHighlights } from "./use-wiki-highlights";
import { WikiHighlightSheet } from "./wiki-highlight-sheet";

// Contrato (ver types.ts): hook llamado en cada render; `markers` con referencia estable;
// `sheet` es el contenido de la hoja para `selectedId`; datos con `view` sólo si `active`,
// sin polling; «Agregar al viaje» con `useTripDraft()`. Cambios al contrato: comentar en #2.

const EMPTY_MARKERS: MapMarker[] = [];
const EMPTY_POIS: OsmPoi[] = [];

/**
 * Zoom 12–<14: destacados de Wikipedia; >=14: POIs de los vector tiles de OpenFreeMap (capa `poi`)
 * con destacados por notoriedad y el resto agrupado (#46), enriquecidos opcionalmente con Overpass (>=15, #36).
 * Sin pareja OSM, el destacado se puede guardar como lugar de Wikipedia (#49).
 */
export const useOsmLayer: ExploreLayer = ({
  view,
  active,
  selectedId,
  onSelect,
  basemapPois,
  requestFit,
}) => {
  const zoom = view?.zoom ?? null;
  const wikiZone = zoom !== null && zoom >= EXPLORE_MIN_ZOOM && zoom < BASEMAP_QUERY_MIN_ZOOM;
  const osmZone = zoom !== null && zoom >= BASEMAP_QUERY_MIN_ZOOM;
  const wiki = useWikiHighlights({ view, active: active && wikiZone });
  const snapshot =
    active && osmZone && basemapPois && basemapPois.zoom >= BASEMAP_QUERY_MIN_ZOOM
      ? basemapPois
      : null;
  const tile = useMemo(() => (snapshot ? parseBasemapPois(snapshot) : null), [snapshot]);
  const extra = useOsmPois({ view, active: active && (view?.zoom ?? 0) >= OSM_MIN_ZOOM });
  const pois = useMemo(
    () => mergeOsmPois(tile?.pois ?? EMPTY_POIS, extra.pois),
    [tile, extra.pois],
  );
  const prominent = useMemo(() => pickProminent(pois), [pois]);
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

  // «Ver de cerca»: encuadra el destacado y, cuando llegan los POIs de los tiles, selecciona el emparejado.
  const [focus, setFocus] = useState<{ place: WikiPlace; at: number } | null>(null);
  const focusId = focus ? `wiki:${focus.place.pageId}` : null;
  const [wikiSaved, setWikiSaved] = useState<Record<number, WikipediaPlaceMatch>>({});
  const focusActive =
    active &&
    focus !== null &&
    osmZone &&
    view !== null &&
    focus.place.lng >= view.bbox[0] &&
    focus.place.lng <= view.bbox[2] &&
    focus.place.lat >= view.bbox[1] &&
    focus.place.lat <= view.bbox[3];
  const focusMatch = useMemo(
    () => (focusActive && focus && tile ? matchWikiToOsm(focus.place, pois) : null),
    [focusActive, focus, tile, pois],
  );
  const focusInView =
    focus !== null &&
    view !== null &&
    focus.place.lng >= view.bbox[0] &&
    focus.place.lng <= view.bbox[2] &&
    focus.place.lat >= view.bbox[1] &&
    focus.place.lat <= view.bbox[3];
  const focusStale =
    focus !== null &&
    ((selectedId !== null && selectedId !== focusId) || (view !== null && !focusInView));
  if (focusStale) setFocus(null); // ajuste de estado durante el render (patrón de React)
  const focusUnmatched = focusActive && focus !== null && tile !== null && focusMatch === null;
  const handledRef = useRef(0);
  useEffect(() => {
    if (!focus || !focusMatch || handledRef.current === focus.at) return;
    handledRef.current = focus.at;
    onSelect(osmPoiKey(focusMatch.osmType, focusMatch.osmId));
  }, [focus, focusMatch, onSelect]);
  const unmatchedRef = useRef(0);
  useEffect(() => {
    if (!focus || !focusUnmatched || unmatchedRef.current === focus.at) return;
    unmatchedRef.current = focus.at;
    onSelect(`wiki:${focus.place.pageId}`);
  }, [focus, focusUnmatched, onSelect]);

  const markers = useMemo<MapMarker[]>(() => {
    if (!active) return EMPTY_MARKERS;
    if (wikiZone) {
      return wiki.places.map((w) => {
        const id = `wiki:${w.pageId}`;
        return {
          id,
          lat: w.lat,
          lng: w.lng,
          label: wikiLabel(w.title),
          state: id === selectedId ? "selected" : wikiSaved[w.pageId] ? "pending" : "external",
          prominent: true,
        };
      });
    }
    const osmMarkers = pois.map((p): MapMarker => {
      const key = osmPoiKey(p.osmType, p.osmId);
      return {
        id: key,
        lat: p.lat,
        lng: p.lng,
        label: p.name,
        state: key === selectedId ? "selected" : matches[key]?.saved ? "pending" : "external",
        prominent: prominent.has(key),
      };
    });
    if (focusUnmatched && focus && focusId) {
      osmMarkers.push({
        id: focusId,
        lat: focus.place.lat,
        lng: focus.place.lng,
        label: wikiLabel(focus.place.title),
        state:
          focusId === selectedId
            ? "selected"
            : wikiSaved[focus.place.pageId]
              ? "pending"
              : "external",
        prominent: true,
      });
    }
    return osmMarkers;
  }, [
    active,
    wikiZone,
    wiki.places,
    pois,
    matches,
    selectedId,
    prominent,
    focus,
    focusUnmatched,
    focusId,
    wikiSaved,
  ]);


  const selectedWiki = !selectedId?.startsWith("wiki:")
    ? undefined
    : wikiZone
      ? wiki.places.find((w) => `wiki:${w.pageId}` === selectedId)
      : focus && selectedId === focusId
        ? focus.place
        : undefined;
  const selected =
    selectedId && !selectedId.startsWith("wiki:")
      ? pois.find((p) => osmPoiKey(p.osmType, p.osmId) === selectedId)
      : undefined;
  let sheet: ReactNode = null;
  if (active && selectedWiki) {
    sheet = (
      <WikiHighlightSheet
        key={selectedWiki.pageId}
        place={selectedWiki}
        osmChecked={!wikiZone}
        saved={wikiSaved[selectedWiki.pageId] ?? null}
        onAdded={(p) => setWikiSaved((m) => ({ ...m, [selectedWiki.pageId]: p }))}
        onZoomIn={() => {
          setFocus({ place: selectedWiki, at: Date.now() });
          requestFit?.([
            selectedWiki.lng - 0.001,
            selectedWiki.lat - 0.001,
            selectedWiki.lng + 0.001,
            selectedWiki.lat + 0.001,
          ]);
          onSelect(null);
        }}
      />
    );
  } else if (active && selected && selectedId) {
    sheet = (
      <OsmPoiSheet
        poi={selected}
        match={matches[selectedId] ?? null}
        onAdded={(place) => setMatches((m) => ({ ...m, [selectedId]: place }))}
      />
    );
  }

  let message: string | null = null;
  if (active) {
    if (zoom !== null && zoom < EXPLORE_MIN_ZOOM)
      message = "Acerca el mapa (zoom 12 o más) para ver lugares.";
    else if (wikiZone && wiki.status === "loading" && wiki.places.length === 0)
      message = "Buscando destacados…";
    else if (wikiZone && wiki.status === "busy")
      message = "Wikipedia está ocupada; mueve el mapa en un momento para reintentar.";
    else if (wikiZone && wiki.status === "error" && wiki.places.length === 0)
      message =
        "No se pudieron cargar los destacados (Wikipedia). Acerca el mapa (zoom 14) para ver lugares de OpenStreetMap.";
    else if (wikiZone)
      message = `Destacados de Wikipedia. Acerca el mapa para ver todos los lugares.${
        wiki.truncated ? " Se muestra el centro de la vista." : ""
      }`;
    else if (focusActive && focus && tile && !focusMatch)
      message = `«${wikiLabel(focus.place.title)}» no está en OpenStreetMap. Puedes agregarlo desde su ficha de Wikipedia.`;
    else if (zoom === null || !basemapPois || basemapPois.zoom < BASEMAP_QUERY_MIN_ZOOM)
      message = "Buscando lugares…";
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
