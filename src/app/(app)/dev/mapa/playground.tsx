"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { LazyRumboMap } from "@/components/map/lazy-rumbo-map";
import { useGeolocation } from "@/components/map/use-geolocation";
import { useTripDraft } from "@/components/explore/use-trip-draft";
import { preferredDirectionsUrl } from "@/lib/directions";
import type { FitTo, LatLng, MapLayer, MapMarker, MapView } from "@/lib/map-types";
import { formatTripDraftSummary } from "@/lib/trip-draft";

const LUGARES: MapMarker[] = [
  { id: "catedral", label: "Catedral de Valencia", lat: 39.4753, lng: -0.3753, state: "pending" },
  { id: "lonja", label: "Lonja de la Seda", lat: 39.4743, lng: -0.3786, state: "visited" },
  { id: "serranos", label: "Torres de Serranos", lat: 39.4794, lng: -0.3762, state: "current" },
  { id: "mercado", label: "Mercado Central", lat: 39.4736, lng: -0.379, state: "pending" },
];
const OSM: MapMarker[] = [
  { id: "virgen", label: "Plaza de la Virgen", lat: 39.4763, lng: -0.375, state: "external" },
  { id: "quart", label: "Torres de Quart", lat: 39.4757, lng: -0.384, state: "external" },
  {
    id: "cac",
    label: "Ciudad de las Artes y las Ciencias",
    lat: 39.4545,
    lng: -0.3505,
    state: "external",
  },
];
const OSM_STYLE = { color: "#DB2777" };
const ROUTE: LatLng[] = ["serranos", "virgen", "catedral", "lonja", "mercado"].map((id) => {
  const m = [...LUGARES, ...OSM].find((x) => x.id === id)!;
  return { lat: m.lat, lng: m.lng };
});
const VALENCIA_BBOX: FitTo = { bbox: [-0.42, 39.44, -0.33, 39.5] };

export function MapPlayground() {
  const [selected, setSelected] = useState<{ layerId: string; id: string } | null>(null);
  const [fit, setFit] = useState<{ fitTo?: FitTo; key: number }>({ key: 0 });
  const [viewInfo, setViewInfo] = useState<{ n: number; view: MapView | null }>({
    n: 0,
    view: null,
  });
  const geo = useGeolocation();
  const { draft, addItem, clear } = useTripDraft();

  const layers = useMemo<MapLayer[]>(() => {
    const mark = (markers: MapMarker[], layerId: string) =>
      markers.map((m) =>
        selected?.layerId === layerId && selected.id === m.id
          ? { ...m, state: "selected" as const }
          : m,
      );
    return [
      { id: "lugares", markers: mark(LUGARES, "lugares") },
      { id: "osm", markers: mark(OSM, "osm"), style: OSM_STYLE },
    ];
  }, [selected]);

  const selectedMarker = selected
    ? [...LUGARES, ...OSM].find((m) => m.id === selected.id) ?? null
    : null;

  function fitWith(fitTo: FitTo) {
    setFit((f) => ({ fitTo, key: f.key + 1 }));
  }

  const summary = formatTripDraftSummary(draft);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Mapa (dev)</h1>
      <div className="relative h-[55dvh] overflow-hidden rounded-lg border">
        <LazyRumboMap
          layers={layers}
          route={ROUTE}
          userLocation={geo.position}
          fitTo={fit.fitTo}
          fitKey={fit.key}
          onMarkerClick={(layerId, id) => setSelected({ layerId, id })}
          onViewChange={(view) => setViewInfo((v) => ({ n: v.n + 1, view }))}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => fitWith("markers")}>
          Encuadrar marcadores
        </Button>
        <Button variant="outline" onClick={() => fitWith("route")}>
          Encuadrar ruta
        </Button>
        <Button variant="outline" onClick={() => fitWith(VALENCIA_BBOX)}>
          Encuadrar Valencia
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {geo.status === "watching" || geo.status === "prompting" ? (
          <Button variant="outline" onClick={geo.stop}>
            Detener
          </Button>
        ) : (
          <Button variant="outline" onClick={geo.start}>
            Activar ubicación
          </Button>
        )}
        <span className="text-sm text-muted-foreground">
          Estado: {geo.status}
          {geo.error ? ` · ${geo.error}` : ""}
        </span>
      </div>

      <div className="text-sm text-muted-foreground">
        <p>
          Último clic: {selected ? `capa ${selected.layerId} · id ${selected.id}` : "ninguno"}
        </p>
        <p>
          onViewChange: {viewInfo.n} llamadas
          {viewInfo.view
            ? ` · zoom ${viewInfo.view.zoom.toFixed(2)} · bbox ${viewInfo.view.bbox
                .map((v) => v.toFixed(4))
                .join(", ")}`
            : ""}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={!selectedMarker}
          onClick={() =>
            selectedMarker &&
            addItem({ kind: "place", id: `dev-${selectedMarker.id}`, name: selectedMarker.label })
          }
        >
          Agregar al viaje
        </Button>
        <Button
          variant="outline"
          onClick={() => addItem({ kind: "route", id: "dev-ruta-centro", name: "Ruta de prueba" })}
        >
          Agregar ruta de prueba
        </Button>
        <Button variant="outline" onClick={clear}>
          Vaciar borrador
        </Button>
        <span className="text-sm">{summary || "Borrador vacío"}</span>
      </div>

      <div>
        <Button
          variant="outline"
          disabled={!selectedMarker}
          onClick={() =>
            selectedMarker &&
            window.open(
              preferredDirectionsUrl(navigator.userAgent, {
                lat: selectedMarker.lat,
                lng: selectedMarker.lng,
              }),
              "_blank",
              "noopener,noreferrer",
            )
          }
        >
          Cómo llegar
        </Button>
      </div>
    </div>
  );
}
