import type { ReactNode } from "react";
import type { BasemapPoiSnapshot, Bbox, MapMarker, MapView } from "@/lib/map-types";
import type { TripDraftDestination } from "@/lib/trip-draft";

export type ExploreMode = "todo" | "guias";
export const DEFAULT_EXPLORE_MODE: ExploreMode = "guias";
export function parseExploreMode(value: string | null): ExploreMode {
  return value === "todo" ? "todo" : DEFAULT_EXPLORE_MODE;
}

/**
 * Contrato de capa del explorador:
 * - una capa es un hook que se llama en cada render del explorer (respetar las reglas de hooks);
 * - `markers` debe tener referencia estable (`useMemo`);
 * - `sheet` es el contenido de la hoja inferior para `selectedId`; el explorer pone el
 *   contenedor y el botón cerrar;
 * - los datos se piden con `view` (bbox/zoom) sólo si `active`, sin polling;
 * - `overlay` (opcional): avisos de estado de la capa, se muestran bajo el buscador mientras la
 *   capa está activa;
 * - `basemapPois` (opcional): snapshot de POIs de los vector tiles que emite el mapa; las capas
 *   que no lo usan lo ignoran (#36);
 * - `requestFit` (opcional): pide al explorer encuadrar un bbox (#46);
 * - «Agregar al viaje» usa `useTripDraft()`;
 * - si se necesita cambiar el contrato, se comenta en #2.
 */
export type ExploreLayerProps = {
  /** Última vista emitida por el mapa (debounced); null antes del primer load. */
  view: MapView | null;
  /** false → no pedir datos; devolver EMPTY_LAYER_RESULT. */
  active: boolean;
  /** Marcador seleccionado en ESTA capa (para state "selected" y para la hoja). */
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** POIs del mapa base (OpenFreeMap) de la última vista; null antes de la primera. */
  basemapPois?: BasemapPoiSnapshot | null;
  /** Pide al explorer encuadrar un bbox (fitBounds, maxZoom 16). */
  requestFit?: (bbox: Bbox) => void;
};
export type ExploreLayerResult = {
  markers: MapMarker[];
  sheet: ReactNode;
  overlay?: ReactNode;
};
export type ExploreLayer = (props: ExploreLayerProps) => ExploreLayerResult;
export const EMPTY_LAYER_RESULT: ExploreLayerResult = { markers: [], sheet: null };

export type ExploreDestination = TripDraftDestination; // RB-14 puede devolver un superconjunto
export type DestinationSearchProps = { onSelect: (destination: ExploreDestination) => void };
