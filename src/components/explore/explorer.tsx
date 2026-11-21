"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { LazyRumboMap } from "@/components/map/lazy-rumbo-map";
import {
  type BasemapPoiSnapshot,
  type Bbox,
  type FitTo,
  type LatLng,
  type MapLayer,
  type MapView,
} from "@/lib/map-types";
import { MAP_FALLBACK_VIEW, START_GATE_MAX_MS, userStartView } from "@/lib/map-start";
import { DestinationSearch } from "./destination-search";
import { EXPLORER_FRAME_CLASS } from "./explorer-frame";
import { useGuidesLayer } from "./guides-layer";
import { useOsmLayer } from "./osm-layer";
import { TripDraftTray } from "./trip-draft-tray";
import { parseExploreMode, type ExploreDestination, type ExploreMode } from "./types";
import { useStartLocation } from "./use-start-location";
import { useTripDraft } from "./use-trip-draft";

type LayerKey = "guides" | "osm";

function bboxContains(b: Bbox, p: LatLng): boolean {
  return p.lng >= b[0] && p.lat >= b[1] && p.lng <= b[2] && p.lat <= b[3];
}

export function Explorer() {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const mode = parseExploreMode(searchParams.get("modo"));
  const [view, setView] = useState<MapView | null>(null);
  const [basemapPois, setBasemapPois] = useState<BasemapPoiSnapshot | null>(null);
  const [selection, setSelection] = useState<{ layerId: LayerKey; id: string } | null>(null);
  const [fit, setFit] = useState<{ fitTo?: FitTo; key: number }>({ key: 0 });
  const [interacted, setInteracted] = useState(false);
  const [jumpTarget, setJumpTarget] = useState<LatLng | null>(null);
  const { setDestination } = useTripDraft();
  const markInteracted = useCallback(() => setInteracted(true), []);
  const onBasemapPois = useCallback((s: BasemapPoiSnapshot) => setBasemapPois(s), []);

  const onSelectGuides = useCallback(
    (id: string | null) => setSelection(id ? { layerId: "guides", id } : null),
    [],
  );
  const onSelectOsm = useCallback(
    (id: string | null) => setSelection(id ? { layerId: "osm", id } : null),
    [],
  );

  const requestFit = useCallback(
    (bbox: Bbox) => {
      setInteracted(true);
      setFit((f) => ({ fitTo: { bbox }, key: f.key + 1 }));
    },
    [],
  );

  const { gated } = useStartLocation((pos) => {
    if (interacted) return;
    const v = userStartView(pos);
    if (!v) return;
    setJumpTarget(v.center);
    setFit((f) => ({ fitTo: v, key: f.key + 1 }));
  });
  // El salto se considera aplicado cuando el snapshot del mapa base ya cubre el destino.
  const jumpPending =
    jumpTarget !== null && !(basemapPois !== null && bboxContains(basemapPois.bbox, jumpTarget));
  useEffect(() => {
    if (jumpTarget === null) return;
    const t = setTimeout(() => setJumpTarget(null), START_GATE_MAX_MS);
    return () => clearTimeout(t);
  }, [jumpTarget]);
  const holdLayers = !interacted && (gated || jumpPending);
  const layerView = holdLayers ? null : view;
  const layerBasemapPois = holdLayers ? null : basemapPois;

  const guides = useGuidesLayer({
    view: layerView,
    active: mode === "guias",
    selectedId: selection?.layerId === "guides" ? selection.id : null,
    onSelect: onSelectGuides,
  });
  const osm = useOsmLayer({
    view: layerView,
    active: mode === "todo",
    selectedId: selection?.layerId === "osm" ? selection.id : null,
    onSelect: onSelectOsm,
    basemapPois: layerBasemapPois,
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
    setInteracted(true);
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
          initialView={MAP_FALLBACK_VIEW}
          onMarkerClick={onMarkerClick}
          onViewChange={setView}
          onBasemapPois={onBasemapPois}
          onUserInteract={markInteracted}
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
            <ToggleGroupItem value="guias">Audioguías</ToggleGroupItem>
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
