import type { Bbox, LatLng, MapLayerStyle, MapMarker, MarkerState } from "./map-types.ts";

export type Position = [number, number];
export type PointFeature<P> = {
  type: "Feature";
  geometry: { type: "Point"; coordinates: Position };
  properties: P;
};
export type LineFeature<P> = {
  type: "Feature";
  geometry: { type: "LineString"; coordinates: Position[] };
  properties: P;
};
export type FeatureCollection<F> = { type: "FeatureCollection"; features: F[] };

export const MARKER_STATE_STYLE: Record<MarkerState, { color: string; radius: number }> = {
  pending: { color: "#0F766E", radius: 7 },
  visited: { color: "#94A3B8", radius: 6 },
  selected: { color: "#F59E0B", radius: 10 },
  current: { color: "#2563EB", radius: 9 },
  external: { color: "#7C3AED", radius: 6 },
};

export function markerPaint(
  state: MarkerState,
  style?: MapLayerStyle,
): { color: string; radius: number } {
  const base = MARKER_STATE_STYLE[state];
  if (style?.color && (state === "pending" || state === "external")) {
    return { color: style.color, radius: base.radius };
  }
  return base;
}

export type MarkerProperties = {
  id: string;
  label: string;
  state: MarkerState;
  color: string;
  radius: number;
};

export function markersToFeatureCollection(
  markers: MapMarker[],
  style?: MapLayerStyle,
): FeatureCollection<PointFeature<MarkerProperties>> {
  return {
    type: "FeatureCollection",
    features: markers.map((m) => {
      const paint = markerPaint(m.state, style);
      return {
        type: "Feature",
        geometry: { type: "Point", coordinates: [m.lng, m.lat] },
        properties: {
          id: m.id,
          label: m.label,
          state: m.state,
          color: paint.color,
          radius: paint.radius,
        },
      };
    }),
  };
}

/** `top`: destacados y no "external" (nunca se agrupan); `clustered`: el resto, en el mismo orden. */
export function splitClusterMarkers(markers: MapMarker[]): {
  clustered: MapMarker[];
  top: MapMarker[];
} {
  const clustered: MapMarker[] = [];
  const top: MapMarker[] = [];
  for (const m of markers) {
    if (m.prominent === true || m.state !== "external") top.push(m);
    else clustered.push(m);
  }
  return { clustered, top };
}

export function routeLineFeatureCollection(
  route: LatLng[],
): FeatureCollection<LineFeature<Record<string, never>>> {
  if (route.length < 2) return { type: "FeatureCollection", features: [] };
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "LineString", coordinates: route.map((p) => [p.lng, p.lat]) },
        properties: {},
      },
    ],
  };
}

export function routeStopsFeatureCollection(
  route: LatLng[],
): FeatureCollection<PointFeature<{ n: string }>> {
  return {
    type: "FeatureCollection",
    features: route.map((p, i) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [p.lng, p.lat] },
      properties: { n: String(i + 1) },
    })),
  };
}

export function pointFeatureCollection(
  p: LatLng | null | undefined,
): FeatureCollection<PointFeature<Record<string, never>>> {
  return {
    type: "FeatureCollection",
    features: p
      ? [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [p.lng, p.lat] },
            properties: {},
          },
        ]
      : [],
  };
}

export function boundsOf(points: LatLng[]): Bbox | null {
  if (points.length === 0) return null;
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const p of points) {
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
  }
  return [minLng, minLat, maxLng, maxLat];
}
