import type { LatLng } from "./map-types.ts";

export type DirectionsOptions = {
  origin?: LatLng;
  mode?: "walking" | "driving" | "transit"; // default walking
};

const APPLE_FLAG = { walking: "w", driving: "d", transit: "r" } as const;

function coord(p: LatLng): string {
  return `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
}

export function googleMapsDirectionsUrl(destination: LatLng, opts: DirectionsOptions = {}): string {
  const params = new URLSearchParams({
    api: "1",
    destination: coord(destination),
    travelmode: opts.mode ?? "walking",
  });
  if (opts.origin) params.set("origin", coord(opts.origin));
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function appleMapsDirectionsUrl(destination: LatLng, opts: DirectionsOptions = {}): string {
  const params = new URLSearchParams({
    daddr: coord(destination),
    dirflg: APPLE_FLAG[opts.mode ?? "walking"],
  });
  if (opts.origin) params.set("saddr", coord(opts.origin));
  return `https://maps.apple.com/?${params.toString()}`;
}

/**
 * Limitación: iPadOS con user agent de escritorio se detecta como no-iOS y
 * abre Google Maps (aceptable).
 */
export function isAppleMobile(userAgent: string): boolean {
  return /iPhone|iPad|iPod/i.test(userAgent);
}

export function preferredDirectionsUrl(
  userAgent: string,
  destination: LatLng,
  opts?: DirectionsOptions,
): string {
  return isAppleMobile(userAgent)
    ? appleMapsDirectionsUrl(destination, opts)
    : googleMapsDirectionsUrl(destination, opts);
}
