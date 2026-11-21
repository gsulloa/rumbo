export type LatLng = { lat: number; lng: number };
/** [west, south, east, north] en grados WGS84 (mismo orden que trips.destination_bbox). */
export type Bbox = [number, number, number, number];
export type MapView = { bbox: Bbox; zoom: number; center: LatLng };
export type MarkerState = "pending" | "visited" | "selected" | "current" | "external";
export type MapMarker = {
  id: string;
  lat: number;
  lng: number;
  label: string;
  state: MarkerState;
  /** En capas con cluster: nunca se agrupa y su etiqueta se ve a cualquier zoom. */
  prominent?: boolean;
};
/** `color` reemplaza el color de los estados "pending" y "external" de esa capa. */
export type MapLayerStyle = { color?: string };
/**
 * Importante: `layers`, `route` y `markers` deben ser referencias estables
 * (`useMemo`): cada referencia nueva vuelve a hacer `setData` en el mapa.
 */
export type MapLayer = {
  id: string;
  markers: MapMarker[];
  style?: MapLayerStyle;
  /** Agrupa los marcadores "external" no destacados. Constante para un mismo id. */
  cluster?: boolean;
};
export type FitTo = "markers" | "route" | { bbox: Bbox } | { center: LatLng; zoom: number };
/** Feature de un vector tile del mapa base, ya plano (sin tipos de maplibre). */
export type BasemapFeature = {
  id: number | string | undefined;
  lng: number;
  lat: number;
  properties: Record<string, unknown>;
};
/** POIs del mapa base para una vista. `available=false`: la fuente no existe o falló. */
export type BasemapPoiSnapshot = {
  bbox: Bbox;
  zoom: number;
  available: boolean;
  features: BasemapFeature[];
};
export type RumboMapProps = {
  /** Referencia estable (`useMemo`). */
  layers?: MapLayer[];
  onMarkerClick?: (layerId: string, markerId: string) => void;
  /** Polilínea numerada 1..n. Referencia estable (`useMemo`). */
  route?: LatLng[];
  userLocation?: LatLng | null;
  fitTo?: FitTo;
  /** Cambia para forzar un nuevo encuadre con el mismo `fitTo`. */
  fitKey?: string | number;
  /** Debounce de 400 ms tras moveend; 1 llamada por gesto. */
  onViewChange?: (view: MapView) => void;
  /** Tras cada moveend (debounced) y con los tiles cargados: POIs turísticos del mapa base. */
  onBasemapPois?: (snapshot: BasemapPoiSnapshot) => void;
  initialView?: { center: LatLng; zoom: number };
  /** Gesto del usuario que mueve el mapa (arrastre, zoom, botones). No se llama en movimientos programáticos. */
  onUserInteract?: () => void;
  /** Del wrapper externo (posicionado `absolute inset-0` por defecto). */
  className?: string;
};
export const DEFAULT_MAP_CENTER: LatLng = { lat: 39.4699, lng: -0.3763 }; // Valencia
export const DEFAULT_MAP_ZOOM = 14;
