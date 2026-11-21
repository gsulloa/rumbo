"use client";

// Regla: ningún archivo fuera de `src/components/map/` importa este archivo ni
// `maplibre-gl`. Las páginas usan `LazyRumboMap` y los tipos vienen de `@/lib/map-types`.

import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  AttributionControl,
  GeolocateControl,
  Map as MapLibreMap,
  NavigationControl,
  type FilterSpecification,
  type ExpressionSpecification,
  type GeoJSONSource,
  type MapGeoJSONFeature,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { cn } from "@/lib/utils";
import {
  CLUSTER_RADIUS_EXPR,
  HIT_QUERY_HALF_PX,
  clusterRadiusPx,
  pickNearestHit,
  type HitCandidate,
} from "@/lib/map-hit";
import {
  boundsOf,
  markersToFeatureCollection,
  pointFeatureCollection,
  routeLineFeatureCollection,
  routeStopsFeatureCollection,
  splitClusterMarkers,
} from "@/lib/map-geojson";
import {
  BASEMAP_POI_FILTER,
  BASEMAP_POI_SOURCE,
  BASEMAP_POI_SOURCE_LAYER,
} from "@/lib/basemap-pois";
import {
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  type BasemapFeature,
  type BasemapPoiSnapshot,
  type Bbox,
  type MapView,
  type RumboMapProps,
} from "@/lib/map-types";

const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const VIEW_CHANGE_DEBOUNCE_MS = 400;
const OSM_ATTRIBUTION_HTML =
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors (ODbL)</a>';

const SRC_ROUTE_LINE = "rumbo-route-line";
const SRC_ROUTE_STOPS = "rumbo-route-stops";
const SRC_USER = "rumbo-user";
const EMPTY = { type: "FeatureCollection", features: [] } as const;

type GeoJsonData = Parameters<GeoJSONSource["setData"]>[0];

function setSourceData(map: MapLibreMap, id: string, data: unknown) {
  (map.getSource(id) as GeoJSONSource | undefined)?.setData(data as GeoJsonData);
}

function addBaseLayers(map: MapLibreMap) {
  map.addSource(SRC_ROUTE_LINE, { type: "geojson", data: EMPTY as unknown as GeoJsonData });
  map.addLayer({
    id: SRC_ROUTE_LINE,
    type: "line",
    source: SRC_ROUTE_LINE,
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": "#0F766E", "line-width": 4, "line-opacity": 0.85 },
  });

  map.addSource(SRC_ROUTE_STOPS, { type: "geojson", data: EMPTY as unknown as GeoJsonData });
  map.addLayer({
    id: "rumbo-route-stops-circle",
    type: "circle",
    source: SRC_ROUTE_STOPS,
    paint: {
      "circle-radius": 10,
      "circle-color": "#0F766E",
      "circle-stroke-color": "#FFFFFF",
      "circle-stroke-width": 2,
    },
  });
  map.addLayer({
    id: "rumbo-route-stops-label",
    type: "symbol",
    source: SRC_ROUTE_STOPS,
    layout: {
      "text-field": ["get", "n"],
      "text-font": ["Noto Sans Bold"],
      "text-size": 11,
      "text-allow-overlap": true,
      "text-ignore-placement": true,
    },
    paint: { "text-color": "#FFFFFF" },
  });

  map.addSource(SRC_USER, { type: "geojson", data: EMPTY as unknown as GeoJsonData });
  map.addLayer({
    id: SRC_USER,
    type: "circle",
    source: SRC_USER,
    paint: {
      "circle-radius": 7,
      "circle-color": "#2563EB",
      "circle-stroke-color": "#FFFFFF",
      "circle-stroke-width": 3,
    },
  });
}

const NOT_CLUSTER: FilterSpecification = ["!", ["has", "point_count"]];
const MARKER_LAYER_SUFFIXES = [
  "-top-label",
  "-top-circle",
  "-label",
  "-circle",
  "-cluster-count",
  "-cluster",
];

function removeMarkerLayer(map: MapLibreMap, srcId: string) {
  for (const suffix of MARKER_LAYER_SUFFIXES) {
    if (map.getLayer(`${srcId}${suffix}`)) map.removeLayer(`${srcId}${suffix}`);
  }
  if (map.getSource(`${srcId}-top`)) map.removeSource(`${srcId}-top`);
  if (map.getSource(srcId)) map.removeSource(srcId);
}

function addMarkerCircle(map: MapLibreMap, id: string, source: string, filter?: FilterSpecification) {
  map.addLayer({
    id,
    type: "circle",
    source,
    ...(filter ? { filter } : {}),
    paint: {
      "circle-color": ["get", "color"],
      "circle-radius": ["get", "radius"],
      "circle-stroke-color": "#FFFFFF",
      "circle-stroke-width": 2,
    },
  });
}

function addMarkerLabel(
  map: MapLibreMap,
  id: string,
  source: string,
  opts: { minzoom?: number; filter?: FilterSpecification },
) {
  map.addLayer({
    id,
    type: "symbol",
    source,
    ...(opts.minzoom !== undefined ? { minzoom: opts.minzoom } : {}),
    ...(opts.filter ? { filter: opts.filter } : {}),
    layout: {
      "text-field": ["get", "label"],
      "text-font": ["Noto Sans Regular"],
      "text-size": 12,
      "text-offset": [0, 1.1],
      "text-anchor": "top",
      "text-optional": true,
    },
    paint: {
      "text-color": "#0F172A",
      "text-halo-color": "#FFFFFF",
      "text-halo-width": 1.5,
    },
  });
}

function addClusterLayers(map: MapLibreMap, srcId: string) {
  map.addLayer({
    id: `${srcId}-cluster`,
    type: "circle",
    source: srcId,
    filter: ["has", "point_count"],
    paint: {
      "circle-color": "#7C3AED",
      "circle-opacity": 0.85,
      "circle-radius": CLUSTER_RADIUS_EXPR as ExpressionSpecification,
      "circle-stroke-color": "#FFFFFF",
      "circle-stroke-width": 2,
    },
  });
  map.addLayer({
    id: `${srcId}-cluster-count`,
    type: "symbol",
    source: srcId,
    filter: ["has", "point_count"],
    layout: {
      "text-field": ["get", "point_count_abbreviated"],
      "text-font": ["Noto Sans Bold"],
      "text-size": 12,
      "text-allow-overlap": true,
      "text-ignore-placement": true,
    },
    paint: { "text-color": "#FFFFFF" },
  });
}

export function RumboMap({
  layers,
  onMarkerClick,
  route,
  userLocation,
  fitTo,
  fitKey,
  onViewChange,
  onBasemapPois,
  initialView,
  onUserInteract,
  className,
}: RumboMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const circleLayerIdsRef = useRef<string[]>([]);
  const circleToLayerIdRef = useRef<Map<string, string>>(new Map());
  const clusterLayerToSourceRef = useRef<Map<string, string>>(new Map());
  const lastFitKeyRef = useRef<string | null>(null);
  const addedLayersRef = useRef<Set<string>>(new Set());

  const emitView = useEffectEvent((view: MapView) => {
    onViewChange?.(view);
  });
  const emitBasemapPois = useEffectEvent((s: BasemapPoiSnapshot) => {
    onBasemapPois?.(s);
  });
  const userInteracted = useEffectEvent(() => {
    onUserInteract?.();
  });
  const wantsBasemapPois = useEffectEvent(() => onBasemapPois !== undefined);
  const markerClicked = useEffectEvent((circleLayerId: string, markerId: string) => {
    const layerId = circleToLayerIdRef.current.get(circleLayerId);
    if (layerId !== undefined) onMarkerClick?.(layerId, markerId);
  });
  const readInitialView = useEffectEvent(
    () => initialView ?? { center: DEFAULT_MAP_CENTER, zoom: DEFAULT_MAP_ZOOM },
  );

  // Creación del mapa (una sola vez).
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const initial = readInitialView();
    const instance = new MapLibreMap({
      container,
      style: STYLE_URL,
      center: [initial.center.lng, initial.center.lat],
      zoom: initial.zoom,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      clickTolerance: 6,
    });
    instance.touchZoomRotate.disableRotation();
    instance.addControl(
      new AttributionControl({ compact: false, customAttribution: OSM_ATTRIBUTION_HTML }),
      "bottom-right",
    );
    instance.addControl(new NavigationControl({ showCompass: false }), "top-right");
    instance.addControl(
      new GeolocateControl({
        positionOptions: { enableHighAccuracy: true },
        trackUserLocation: true,
      }),
      "top-right",
    );

    let basemapError = false;
    instance.on("error", (e) => {
      if ((e as { sourceId?: unknown }).sourceId === BASEMAP_POI_SOURCE) basemapError = true;
    });
    const collectBasemapPois = () => {
      if (!wantsBasemapPois()) return;
      const b = instance.getBounds();
      const bbox: Bbox = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
      if (!instance.getSource(BASEMAP_POI_SOURCE)) {
        emitBasemapPois({ bbox, zoom: instance.getZoom(), available: false, features: [] });
        return;
      }
      const features: BasemapFeature[] = [];
      const found = instance.querySourceFeatures(BASEMAP_POI_SOURCE, {
        sourceLayer: BASEMAP_POI_SOURCE_LAYER,
        filter: BASEMAP_POI_FILTER as unknown as FilterSpecification,
      });
      for (const f of found) {
        const g = f.geometry;
        let coord: number[] | undefined;
        if (g.type === "Point") coord = g.coordinates;
        else if (g.type === "MultiPoint") coord = g.coordinates[0];
        if (!coord) continue;
        features.push({
          id: f.id,
          lng: coord[0],
          lat: coord[1],
          properties: { ...f.properties },
        });
      }
      emitBasemapPois({
        bbox,
        zoom: instance.getZoom(),
        available: !(basemapError && features.length === 0),
        features,
      });
    };

    // Un solo listener `idle` pendiente: collectBasemapPois lee los bounds del momento, así que basta uno aunque haya varios moveend.
    let idlePending = false;
    const collectOnIdle = () => {
      idlePending = false;
      collectBasemapPois();
    };

    let timer: ReturnType<typeof setTimeout> | undefined;
    const emitViewSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const b = instance.getBounds();
        const c = instance.getCenter();
        emitView({
          bbox: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()],
          zoom: instance.getZoom(),
          center: { lat: c.lat, lng: c.lng },
        });
        basemapError = false;
        // `once`, nunca `on("idle")`: cada setData de marcadores dispara otro idle (bucle).
        if (instance.areTilesLoaded()) {
          if (idlePending) {
            instance.off("idle", collectOnIdle);
            idlePending = false;
          }
          collectBasemapPois();
        } else if (!idlePending) {
          idlePending = true;
          instance.once("idle", collectOnIdle);
        }
      }, VIEW_CHANGE_DEBOUNCE_MS);
    };

    instance.on("load", () => {
      addBaseLayers(instance);
      setMap(instance);
      emitViewSoon();
    });
    instance.on("moveend", emitViewSoon);
    instance.on("movestart", (e) => {
      if ((e as { originalEvent?: unknown }).originalEvent) userInteracted();
    });
    type Hit = { feature: MapGeoJSONFeature; isCluster: boolean };
    const hitAt = (point: { x: number; y: number }): Hit | null => {
      const clusterIds = [...clusterLayerToSourceRef.current.keys()];
      const all = [...circleLayerIdsRef.current, ...clusterIds];
      if (!all.length) return null;
      const h = HIT_QUERY_HALF_PX;
      const features = instance.queryRenderedFeatures(
        [
          [point.x - h, point.y - h],
          [point.x + h, point.y + h],
        ],
        { layers: all },
      );
      const markers: HitCandidate<Hit>[] = [];
      const clusters: HitCandidate<Hit>[] = [];
      for (const f of features) {
        if (f.geometry.type !== "Point") continue;
        const [lng, lat] = f.geometry.coordinates;
        const p = instance.project([lng, lat]);
        const isCluster = clusterLayerToSourceRef.current.has(f.layer.id);
        const radius = isCluster
          ? clusterRadiusPx(Number(f.properties.point_count))
          : Number(f.properties.radius) || 7;
        (isCluster ? clusters : markers).push({
          x: p.x,
          y: p.y,
          radius,
          item: { feature: f, isCluster },
        });
      }
      return pickNearestHit(point, [...markers, ...clusters]);
    };
    instance.on("click", (e) => {
      const hit = hitAt(e.point);
      if (!hit) return;
      const c = hit.feature;
      if (!hit.isCluster) {
        markerClicked(c.layer.id, String(c.properties.id));
        return;
      }
      const clusterId = c.properties?.cluster_id;
      const srcId = clusterLayerToSourceRef.current.get(c.layer.id);
      if (typeof clusterId !== "number" || !srcId || c.geometry.type !== "Point") return;
      const [lng, lat] = c.geometry.coordinates;
      void (instance.getSource(srcId) as GeoJSONSource | undefined)
        ?.getClusterExpansionZoom(clusterId)
        .then((z) => instance.easeTo({ center: [lng, lat], zoom: Math.min(z, 18) }))
        .catch(() => {});
    });
    let hoverFrame = 0;
    let hoverPoint: { x: number; y: number } | null = null;
    instance.on("mousemove", (e) => {
      hoverPoint = e.point;
      if (hoverFrame) return;
      hoverFrame = requestAnimationFrame(() => {
        hoverFrame = 0;
        if (!hoverPoint) return;
        instance.getCanvas().style.cursor = hitAt(hoverPoint) ? "pointer" : "";
      });
    });

    return () => {
      clearTimeout(timer);
      if (hoverFrame) cancelAnimationFrame(hoverFrame);
      instance.remove();
      addedLayersRef.current = new Set();
      circleLayerIdsRef.current = [];
      circleToLayerIdRef.current = new Map();
      clusterLayerToSourceRef.current = new Map();
      lastFitKeyRef.current = null;
      setMap(null);
    };
  }, []);

  // Capas de marcadores.
  useEffect(() => {
    if (!map) return;
    const current = new Set<string>();
    const circleIds: string[] = [];
    const circleToLayer = new Map<string, string>();
    const clusterToSource = new Map<string, string>();
    for (const layer of layers ?? []) {
      const srcId = `rumbo-layer-${layer.id}`;
      const topId = `${srcId}-top`;
      const circleId = `${srcId}-circle`;
      const topCircleId = `${topId}-circle`;
      const src = map.getSource(srcId) as GeoJSONSource | undefined;
      if (layer.cluster) {
        const { clustered, top } = splitClusterMarkers(layer.markers);
        const data = markersToFeatureCollection(clustered, layer.style);
        const topData = markersToFeatureCollection(top, layer.style);
        if (src) {
          src.setData(data as GeoJsonData);
          setSourceData(map, topId, topData);
        } else {
          map.addSource(srcId, {
            type: "geojson",
            data: data as GeoJsonData,
            cluster: true,
            clusterRadius: 50,
            clusterMaxZoom: 15,
          });
          map.addSource(topId, { type: "geojson", data: topData as GeoJsonData });
          addClusterLayers(map, srcId);
          addMarkerCircle(map, circleId, srcId, NOT_CLUSTER);
          addMarkerLabel(map, `${srcId}-label`, srcId, { minzoom: 14, filter: NOT_CLUSTER });
          addMarkerCircle(map, topCircleId, topId);
          addMarkerLabel(map, `${topId}-label`, topId, {});
        }
        circleIds.push(circleId, topCircleId);
        circleToLayer.set(topCircleId, layer.id);
        clusterToSource.set(`${srcId}-cluster`, srcId);
      } else {
        const data = markersToFeatureCollection(layer.markers, layer.style);
        if (src) {
          src.setData(data as GeoJsonData);
        } else {
          map.addSource(srcId, { type: "geojson", data: data as GeoJsonData });
          addMarkerCircle(map, circleId, srcId);
          addMarkerLabel(map, `${srcId}-label`, srcId, { minzoom: 14 });
        }
        circleIds.push(circleId);
      }
      current.add(layer.id);
      circleToLayer.set(circleId, layer.id);
    }
    for (const oldId of addedLayersRef.current) {
      if (current.has(oldId)) continue;
      removeMarkerLayer(map, `rumbo-layer-${oldId}`);
    }
    addedLayersRef.current = current;
    circleLayerIdsRef.current = circleIds;
    circleToLayerIdRef.current = circleToLayer;
    clusterLayerToSourceRef.current = clusterToSource;
  }, [map, layers]);

  // Ruta.
  useEffect(() => {
    if (!map) return;
    setSourceData(map, SRC_ROUTE_LINE, routeLineFeatureCollection(route ?? []));
    setSourceData(map, SRC_ROUTE_STOPS, routeStopsFeatureCollection(route ?? []));
  }, [map, route]);

  // Ubicación del usuario.
  const userLat = userLocation?.lat;
  const userLng = userLocation?.lng;
  useEffect(() => {
    if (!map) return;
    setSourceData(
      map,
      SRC_USER,
      pointFeatureCollection(
        userLat !== undefined && userLng !== undefined ? { lat: userLat, lng: userLng } : null,
      ),
    );
  }, [map, userLat, userLng]);

  // Encuadre.
  useEffect(() => {
    if (!map || !fitTo) return;
    const key = JSON.stringify([fitTo, fitKey ?? null]);
    if (key === lastFitKeyRef.current) return;
    if (typeof fitTo === "object" && "center" in fitTo) {
      map.jumpTo({ center: [fitTo.center.lng, fitTo.center.lat], zoom: fitTo.zoom });
      lastFitKeyRef.current = key;
      return;
    }
    let bbox;
    if (fitTo === "markers") {
      bbox = boundsOf((layers ?? []).flatMap((l) => l.markers));
    } else if (fitTo === "route") {
      bbox = boundsOf(route ?? []);
    } else {
      bbox = fitTo.bbox;
    }
    if (!bbox) return;
    const [w, s, e, n] = bbox;
    map.fitBounds(
      [
        [w, s],
        [e, n],
      ],
      { padding: 48, maxZoom: 16 },
    );
    lastFitKeyRef.current = key;
  }, [map, fitTo, fitKey, layers, route]);

  return (
    <div className={cn("absolute inset-0", className)}>
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
