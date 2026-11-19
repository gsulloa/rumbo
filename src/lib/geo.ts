export type LatLng = { lat: number; lng: number };
/** Grados WGS84. No maneja el antimeridiano (west > east): fuera de alcance para uso urbano. */
export type BBox = { south: number; west: number; north: number; east: number };

export const EARTH_RADIUS_METERS = 6_371_008.8;
export const DEFAULT_WALKING_SPEED_KMH = 4.5;
export const DEFAULT_DETOUR_FACTOR = 1.3;

const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Distancia haversine en metros entre dos puntos WGS84. */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Minutos a pie para una distancia en línea recta, con factor de desvío. */
export function walkMinutes(
  meters: number,
  speedKmh = DEFAULT_WALKING_SPEED_KMH,
  detourFactor = DEFAULT_DETOUR_FACTOR,
): number {
  if (speedKmh <= 0) throw new RangeError("La velocidad debe ser mayor que 0.");
  if (detourFactor <= 0) {
    throw new RangeError("El factor de desvío debe ser mayor que 0.");
  }
  if (meters <= 0) return 0;
  return (meters * detourFactor) / ((speedKmh * 1000) / 60);
}

/** Caja envolvente de un conjunto de puntos, o null si no hay puntos. */
export function boundsOf(points: readonly LatLng[]): BBox | null {
  if (points.length === 0) return null;
  let south = Infinity;
  let north = -Infinity;
  let west = Infinity;
  let east = -Infinity;
  for (const p of points) {
    if (p.lat < south) south = p.lat;
    if (p.lat > north) north = p.lat;
    if (p.lng < west) west = p.lng;
    if (p.lng > east) east = p.lng;
  }
  return { south, west, north, east };
}

/** Indica si el punto está dentro de la caja (bordes inclusivos). */
export function bboxContains(bbox: BBox, point: LatLng): boolean {
  return (
    point.lat >= bbox.south &&
    point.lat <= bbox.north &&
    point.lng >= bbox.west &&
    point.lng <= bbox.east
  );
}
