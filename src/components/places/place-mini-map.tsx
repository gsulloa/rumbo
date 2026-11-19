"use client";

import { useMemo } from "react";
import { LazyRumboMap } from "@/components/map/lazy-rumbo-map";
import type { MapLayer } from "@/lib/map-types";

export function PlaceMiniMap({
  id,
  name,
  lat,
  lng,
}: {
  id: string;
  name: string;
  lat: number;
  lng: number;
}) {
  const layers = useMemo<MapLayer[]>(
    () => [{ id: "place", markers: [{ id, lat, lng, label: name, state: "pending" }] }],
    [id, name, lat, lng],
  );
  const initialView = useMemo(() => ({ center: { lat, lng }, zoom: 16 }), [lat, lng]);
  return (
    <div className="relative h-48 overflow-hidden rounded-lg border">
      <LazyRumboMap layers={layers} initialView={initialView} />
    </div>
  );
}
