"use client";

import { useCallback, useMemo, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { LazyRumboMap } from "@/components/map/lazy-rumbo-map";
import {
  DEFAULT_MAP_CENTER,
  type BasemapPoiSnapshot,
  type Bbox,
  type FitTo,
  type MapLayer,
  type MapView,
} from "@/lib/map-types";
import { OSM_MIN_ZOOM } from "@/lib/overpass";
import { DestinationSearch } from "./destination-search";
import { EXPLORER_FRAME_CLASS } from "./explorer-frame";
import { useGuidesLayer } from "./guides-layer";
import { useOsmLayer } from "./osm-layer";
import { TripDraftTray } from "./trip-draft-tray";
import { parseExploreMode, type ExploreDestination, type ExploreMode } from "./types";
import { useTripDraft } from "./use-trip-draft";

type LayerKey = "guides" | "osm";

// Abre al umbral de OSM para que "Explorar todo" cargue sin hacer zoom (#31).
const EXPLORER_INITIAL_VIEW = { center: DEFAULT_MAP_CENTER, zoom: OSM_MIN_ZOOM };

export function Explorer() {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const mode = parseExploreMode(searchParams.get("modo"));
  const [view, setView] = useState<MapView | null>(null);
  const [basemapPois, setBasemapPois] = useState<BasemapPoiSnapshot | null>(null);
  const [selection, setSelection] = useState<{ layerId: LayerKey; id: string } | null>(null);
  const [fit, setFit] = useState<{ fitTo?: FitTo; key: number }>({ key: 0 });
  const { setDestination } = useTripDraft();

  const onSelectGuides = useCallback(
    (id: string | null) => setSelection(id ? { layerId: "guides", id } : null),
    [],
  );
  const onSelectOsm = useCallback(
    (id: string | null) => setSelection(id ? { layerId: "osm", id } : null),
    [],
  );

  const requestFit = useCallback(
    (bbox: Bbox) => setFit((f) => ({ fitTo: { bbox }, key: f.key + 1 })),
    [],
  );

  const guides = useGuidesLayer({
    view,
    active: mode === "guias",
    selectedId: selection?.layerId === "guides" ? selection.id : null,
    onSelect: onSelectGuides,
  });
  const osm = useOsmLayer({
    view,
    active: mode === "todo",
    selectedId: selection?.layerId === "osm" ? selection.id : null,
    onSelect: onSelectOsm,
    basemapPois,
    requestFit,
  });

  const activeId: LayerKey = mode === "guias" ? "guides" : "osm";
  const active = mode === "guias" ? guides : osm;
  const activeMarkers = active.markers;
  const layers = useMemo<MapLayer[]>(
    () => [{ id: activeId, markers: activeMarkers, cluster: activeId === "osm" }],
    [activeId, activeMarkers],
  );

  function changeMode(next: ExploreMode) {
    if (next === mode) return;
    const p = new URLSearchParams(searchParams.toString());
    p.set("modo", next);
    window.history.replaceState(null, "", `${pathname}?${p.toString()}`);
    setSelection(null);
  }

  function onMarkerClick(layerId: string, id: string) {
    if (layerId === "guides" || layerId === "osm") setSelection({ layerId, id });
  }

  function onDestination(d: ExploreDestination) {
    requestFit(d.bbox);
    setDestination(d);
  }

  return (
    <div className={EXPLORER_FRAME_CLASS}>
      <div className="relative min-h-0 flex-1">
        <LazyRumboMap
          layers={layers}
          initialView={EXPLORER_INITIAL_VIEW}
          onMarkerClick={onMarkerClick}
          onViewChange={setView}
          onBasemapPois={setBasemapPois}
          fitTo={fit.fitTo}
          fitKey={fit.key}
        />
        <div className="pointer-events-none absolute left-3 right-14 top-3 z-10 flex flex-col items-start gap-2">
          <ToggleGroup
            aria-label="Modo del mapa"
            variant="outline"
            size="sm"
            spacing={0}
            value={[mode]}
            onValueChange={(v) => {
              const n = v[0];
              if (n === "todo" || n === "guias") changeMode(n);
            }}
            className="pointer-events-auto bg-background shadow-sm"
          >
            <ToggleGroupItem value="todo">Explorar todo</ToggleGroupItem>
            <ToggleGroupItem value="guias">Mis audioguías</ToggleGroupItem>
          </ToggleGroup>
          <div className="pointer-events-auto w-full max-w-sm">
            <DestinationSearch onSelect={onDestination} />
          </div>
          {active.overlay ? <div className="pointer-events-auto max-w-sm">{active.overlay}</div> : null}
        </div>
      </div>
      {selection && selection.layerId === activeId && active.sheet ? (
        <section
          aria-label="Detalle del lugar"
          className="relative max-h-[45dvh] overflow-y-auto border-t bg-background p-4"
        >
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Cerrar"
            className="absolute right-2 top-2"
            onClick={() => setSelection(null)}
          >
            <X />
          </Button>
          {active.sheet}
        </section>
      ) : null}
      <TripDraftTray />
    </div>
  );
}
