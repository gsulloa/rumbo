"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { LatLng } from "@/lib/map-types";

export type GeolocationStatus = "idle" | "prompting" | "watching" | "denied" | "unavailable";
export type GeoPosition = LatLng & { accuracy: number; timestamp: number };
export type UseGeolocationOptions = {
  enableHighAccuracy?: boolean;
  maximumAge?: number;
  timeout?: number;
};

/** Sin auto-start: el permiso de ubicación se pide sólo tras un gesto (`start`). */
export function useGeolocation(options?: UseGeolocationOptions) {
  const [status, setStatus] = useState<GeolocationStatus>("idle");
  const [position, setPosition] = useState<GeoPosition | null>(null);
  const [error, setError] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const hasPositionRef = useRef(false);
  const optionsRef = useRef(options);

  useEffect(() => {
    optionsRef.current = options;
  });

  const clear = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== "undefined") {
      navigator.geolocation.clearWatch(watchIdRef.current);
    }
    watchIdRef.current = null;
  }, []);

  const stop = useCallback(() => {
    clear();
    setStatus("idle");
  }, [clear]);

  const start = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setStatus("unavailable");
      setError("Tu navegador no permite obtener la ubicación.");
      return;
    }
    if (watchIdRef.current !== null) return;
    setStatus("prompting");
    setError(null);
    watchIdRef.current = navigator.geolocation.watchPosition(
      (p) => {
        hasPositionRef.current = true;
        setStatus("watching");
        setError(null);
        setPosition({
          lat: p.coords.latitude,
          lng: p.coords.longitude,
          accuracy: p.coords.accuracy,
          timestamp: p.timestamp,
        });
      },
      (err) => {
        if (err.code === 1) {
          clear();
          setStatus("denied");
          setError("Permiso de ubicación denegado.");
        } else if (err.code === 2) {
          setStatus("unavailable");
          setError("No se pudo obtener la ubicación.");
        } else if (!hasPositionRef.current) {
          setStatus("unavailable");
          setError("No se pudo obtener la ubicación.");
        }
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000, ...optionsRef.current },
    );
  }, [clear]);

  useEffect(() => clear, [clear]);

  return { status, position, error, start, stop };
}
