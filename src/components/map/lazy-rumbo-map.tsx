"use client";

import dynamic from "next/dynamic";
import type { RumboMapProps } from "@/lib/map-types";

const DynamicRumboMap = dynamic(() => import("./rumbo-map").then((m) => m.RumboMap), {
  ssr: false,
  loading: () => (
    <div className="absolute inset-0 animate-pulse bg-muted" aria-label="Cargando mapa" />
  ),
});

/** Único punto de entrada al mapa: MapLibre sólo se descarga en páginas que lo usan. */
export function LazyRumboMap(props: RumboMapProps) {
  return <DynamicRumboMap {...props} />;
}
