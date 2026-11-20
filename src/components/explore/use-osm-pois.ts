"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { MapView } from "@/lib/map-types";
import {
  OSM_CACHE_MAX_CELLS,
  OSM_CACHE_TTL_MS,
  OSM_MAX_CELLS_PER_VIEW,
  OSM_MIN_ZOOM,
  OSM_RESULT_LIMIT,
  TtlLruCache,
  bboxOfCells,
  buildOverpassQuery,
  cellOfPoint,
  cellsForBbox,
  fetchFailureAction,
  osmPoiKey,
  overpassRemarkError,
  parseOverpass,
  parseOverpassEndpoints,
  snapBbox,
  type OsmPoi,
} from "@/lib/overpass";

export type OsmPoisStatus = "idle" | "zoom" | "too-large" | "loading" | "ready" | "busy" | "error";

export type OsmPoisErrorKind = "network" | "http" | null;

// Overpass es enriquecimiento opt-in (#36): sin NEXT_PUBLIC_OVERPASS_URL no se hace ninguna request.
export const OVERPASS_ENABLED = Boolean(process.env.NEXT_PUBLIC_OVERPASS_URL?.trim());
const OVERPASS_URLS = parseOverpassEndpoints(process.env.NEXT_PUBLIC_OVERPASS_URL);
// Índice del endpoint que funcionó por última vez (datos públicos; memoria de módulo).
let endpointIdx = 0;
// Datos públicos de OSM (no por usuario): seguro mantener en memoria de módulo.
// `partialAt`: nº de celdas de la consulta si la respuesta vino truncada (0 = completa).
type CellEntry = { pois: OsmPoi[]; partialAt: number };
const cellCache = new TtlLruCache<CellEntry>(OSM_CACHE_MAX_CELLS, OSM_CACHE_TTL_MS);
const DEBOUNCE_MS = 800;
const BACKOFF_MS = [2000, 4000, 8000];
const FETCH_TIMEOUT_MS = 20000;

const EMPTY: OsmPoi[] = [];

function collect(cells: string[]): OsmPoi[] {
  const seen = new Set<string>();
  const out: OsmPoi[] = [];
  for (const k of cells) {
    for (const p of cellCache.get(k)?.pois ?? []) {
      const key = osmPoiKey(p.osmType, p.osmId);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(p);
    }
  }
  return out;
}

export function useOsmPois(params: { view: MapView | null; active: boolean }): {
  pois: OsmPoi[];
  status: OsmPoisStatus;
  truncated: boolean;
  fetchedKeys: number;
  errorKind: OsmPoisErrorKind;
  retry: () => void;
} {
  const { view, active: requested } = params;
  const active = requested && OVERPASS_ENABLED;
  // Estado de la consulta en curso; `version` fuerza releer la caché tras cada respuesta.
  const [net, setNet] = useState<{
    status: "loading" | "busy" | "error" | "done";
    truncated: boolean;
    version: number;
    errorKind: OsmPoisErrorKind;
  }>({ status: "done", truncated: false, version: 0, errorKind: null });
  const [retryNonce, setRetryNonce] = useState(0);
  const retry = useCallback(() => {
    endpointIdx = 0;
    setRetryNonce((n) => n + 1);
  }, []);
  const [fetchedKeys, setFetchedKeys] = useState(0);

  const west = view?.bbox[0];
  const south = view?.bbox[1];
  const east = view?.bbox[2];
  const north = view?.bbox[3];
  const zoom = view?.zoom;

  // Derivado en render: sin setState síncrono en efectos.
  const plan = useMemo(() => {
    if (
      !active ||
      west === undefined ||
      south === undefined ||
      east === undefined ||
      north === undefined ||
      zoom === undefined
    ) {
      return { kind: "idle" as const };
    }
    if (zoom < OSM_MIN_ZOOM) return { kind: "zoom" as const };
    const cells = cellsForBbox(snapBbox([west, south, east, north]));
    if (cells.length > OSM_MAX_CELLS_PER_VIEW) return { kind: "too-large" as const };
    return { kind: "cells" as const, cells };
  }, [active, west, south, east, north, zoom]);

  const cells = plan.kind === "cells" ? plan.cells : null;
  const missing = useMemo(
    // `net.version` fuerza reevaluar tras llenar la caché.
    // Una celda parcial (respuesta truncada) se vuelve a pedir al acercar (menos celdas).
    () =>
      cells
        ? cells.filter((k) => {
            const e = cellCache.get(k);
            return !e || (e.partialAt > cells.length && e.partialAt > 1);
          })
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cells, net.version],
  );
  const pois = useMemo(
    () => (cells ? collect(cells) : EMPTY),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cells, net.version],
  );
  const missingKey = missing.join("|");

  useEffect(() => {
    if (!cells || missing.length === 0) return;
    const controller = new AbortController();
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const wanted = missing;

    // Prueba el siguiente endpoint de la lista; devuelve true si relanzó la consulta.
    function tryNext(attempt: number, hops: number): boolean {
      if (hops >= OVERPASS_URLS.length - 1) return false;
      endpointIdx = (endpointIdx + 1) % OVERPASS_URLS.length;
      void run(attempt, hops + 1);
      return true;
    }

    function failAll(errorKind: "network" | "http") {
      endpointIdx = 0;
      setNet((n) => ({ ...n, status: "error", errorKind }));
    }

    async function run(attempt: number, hops: number) {
      setNet((n) => ({ ...n, status: "loading", errorKind: null }));
      // Timeout por intento (compatible con Safari antiguo: sin AbortSignal.any).
      const attemptController = new AbortController();
      const onAbort = () => attemptController.abort();
      controller.signal.addEventListener("abort", onAbort);
      const timeoutId = setTimeout(() => attemptController.abort(), FETCH_TIMEOUT_MS);
      try {
        const url = OVERPASS_URLS[endpointIdx % OVERPASS_URLS.length];
        const res = await fetch(url, {
          method: "POST",
          body: new URLSearchParams({ data: buildOverpassQuery(bboxOfCells(wanted)) }),
          signal: attemptController.signal,
        });
        if (res.status === 429 || res.status === 504) {
          setNet((n) => ({ ...n, status: "busy" }));
          if (attempt < BACKOFF_MS.length) {
            retryTimer = setTimeout(() => void run(attempt + 1, hops), BACKOFF_MS[attempt]);
          }
          return;
        }
        if (!res.ok) {
          if (tryNext(attempt, hops)) return;
          failAll("http");
          return;
        }
        const json: unknown = await res.json();
        if (overpassRemarkError(json)) {
          setNet((n) => ({ ...n, status: "busy" }));
          if (attempt < BACKOFF_MS.length) {
            retryTimer = setTimeout(() => void run(attempt + 1, hops), BACKOFF_MS[attempt]);
          }
          return;
        }
        const list = parseOverpass(json);
        const truncated = list.length >= OSM_RESULT_LIMIT;
        const partialAt = truncated ? wanted.length : 0;
        const byCell = new Map<string, OsmPoi[]>();
        for (const p of list) {
          const k = cellOfPoint(p.lat, p.lng);
          const arr = byCell.get(k);
          if (arr) arr.push(p);
          else byCell.set(k, [p]);
        }
        for (const k of wanted) cellCache.set(k, { pois: byCell.get(k) ?? [], partialAt });
        setNet((n) => ({
          status: "done",
          truncated,
          version: n.version + 1,
          errorKind: null,
        }));
        setFetchedKeys((n) => n + 1);
      } catch {
        if (fetchFailureAction(controller.signal.aborted) === "ignore") return;
        if (tryNext(attempt, hops)) return;
        failAll("network");
      } finally {
        clearTimeout(timeoutId);
        controller.signal.removeEventListener("abort", onAbort);
      }
    }

    const timer = setTimeout(() => void run(0, 0), DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      if (retryTimer) clearTimeout(retryTimer);
      controller.abort();
    };
    // `missingKey` identifica el conjunto de celdas faltantes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cells, missingKey, retryNonce]);

  let status: OsmPoisStatus;
  if (plan.kind === "idle") status = "idle";
  else if (plan.kind === "zoom") status = "zoom";
  else if (plan.kind === "too-large") status = "too-large";
  else if (missing.length === 0) status = "ready";
  else status = net.status === "done" ? "loading" : net.status;

  return {
    pois,
    status,
    truncated: status === "ready" && net.truncated,
    fetchedKeys,
    errorKind: status === "error" ? net.errorKind : null,
    retry,
  };
}
