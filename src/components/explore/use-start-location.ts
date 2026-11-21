"use client";

// La posición solo se usa en el cliente para centrar el mapa; no se guarda ni se envía al servidor.

import { useEffect, useEffectEvent, useState } from "react";
import type { LatLng } from "@/lib/map-types";
import {
  START_GATE_MAX_MS,
  START_GEO_OPTIONS,
  shouldGateLayers,
  startLocateAction,
  type StartPermission,
} from "@/lib/map-start";

export function useStartLocation(onPosition: (pos: LatLng) => void): { gated: boolean } {
  const [permission, setPermission] = useState<StartPermission | null>(null);
  const [expired, setExpired] = useState(false);
  const [failed, setFailed] = useState(false);
  const [hasPosition, setHasPosition] = useState(false);
  const emitPosition = useEffectEvent((pos: LatLng) => onPosition(pos));

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => setExpired(true), START_GATE_MAX_MS);
    let query: Promise<string>;
    try {
      query = navigator.permissions
        ? navigator.permissions.query({ name: "geolocation" as PermissionName }).then(
            (s) => s.state,
            () => "prompt",
          )
        : Promise.resolve("prompt");
    } catch {
      query = Promise.resolve("prompt");
    }
    void query.then((state) => {
      if (cancelled) return;
      const p: StartPermission =
        typeof navigator.geolocation === "undefined"
          ? "unsupported"
          : state === "granted" || state === "denied"
            ? state
            : "prompt";
      setPermission(p);
      if (startLocateAction(p) === "skip") return;
      navigator.geolocation.getCurrentPosition(
        (gp) => {
          if (cancelled) return;
          setHasPosition(true);
          emitPosition({ lat: gp.coords.latitude, lng: gp.coords.longitude });
        },
        () => {
          if (!cancelled) setFailed(true);
        },
        START_GEO_OPTIONS,
      );
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  return { gated: shouldGateLayers({ permission, expired, failed, hasPosition }) };
}
