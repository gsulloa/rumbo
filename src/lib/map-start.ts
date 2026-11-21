import { DEFAULT_MAP_CENTER, type LatLng } from "./map-types.ts";
import { OSM_MIN_ZOOM } from "./overpass.ts";

// Zoom 15 para que «Explorar todo» cargue sin hacer zoom (#31).
export const MAP_START_ZOOM = OSM_MIN_ZOOM;

/** Vista de respaldo (Valencia). Referencia estable a nivel de módulo. */
export const MAP_FALLBACK_VIEW = { center: DEFAULT_MAP_CENTER, zoom: MAP_START_ZOOM };

/** Máximo que se retienen las capas esperando la ubicación. */
export const START_GATE_MAX_MS = 3_000;

export const START_GEO_OPTIONS = {
  enableHighAccuracy: false,
  maximumAge: 300_000,
  timeout: 8_000,
};

export type StartPermission = "granted" | "prompt" | "denied" | "unsupported";

export function startLocateAction(permission: StartPermission): "locate" | "skip" {
  return permission === "denied" || permission === "unsupported" ? "skip" : "locate";
}

/** `permission === null` significa "consultando el permiso". */
export function shouldGateLayers(input: {
  permission: StartPermission | null;
  expired: boolean;
  failed: boolean;
  hasPosition: boolean;
}): boolean {
  return (
    !input.expired &&
    !input.failed &&
    !input.hasPosition &&
    (input.permission === null || input.permission === "granted")
  );
}

export function userStartView(pos: {
  lat: number;
  lng: number;
}): { center: LatLng; zoom: number } | null {
  const { lat, lng } = pos;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { center: { lat, lng }, zoom: MAP_START_ZOOM };
}
