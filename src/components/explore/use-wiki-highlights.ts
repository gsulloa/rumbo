"use client";

import { useEffect, useMemo, useState } from "react";
import type { MapView } from "@/lib/map-types";
import { TtlLruCache } from "@/lib/overpass";
import {
  WIKI_API_USER_AGENT,
  WIKI_MAX_CELLS_PER_VIEW,
  WIKI_MIN_ZOOM,
  buildGeosearchUrl,
  parseWikiGeosearch,
  selectWikiHighlights,
  wikiCellCenter,
  wikiCellsForBbox,
  wikiMissingCells,
  type WikiPlace,
} from "@/lib/wiki-geosearch";

export type WikiHighlightsStatus = "idle" | "loading" | "ready" | "busy" | "error";

// Datos públicos de Wikipedia (no por usuario): seguro mantener en memoria de módulo.
const cellCache = new TtlLruCache<WikiPlace[]>(64, 24 * 60 * 60 * 1000);
const DEBOUNCE_MS = 800;
const EMPTY: WikiPlace[] = [];

/**
 * Destacados de Wikipedia (GeoSearch) para la vista. Celdas de 0,05° con caché; peticiones en serie,
 * con debounce, cancelación al mover y sin reintentos automáticos.
 */
export function useWikiHighlights(params: { view: MapView | null; active: boolean }): {
  places: WikiPlace[];
  status: WikiHighlightsStatus;
  truncated: boolean;
} {
  const { view, active } = params;
  const [net, setNet] = useState<{
    status: "loading" | "busy" | "error" | "done";
    version: number;
    key: string;
  }>({ status: "done", version: 0, key: "" });

  const w = view?.bbox[0];
  const s = view?.bbox[1];
  const e = view?.bbox[2];
  const n = view?.bbox[3];
  const zoom = view?.zoom;
  const plan = useMemo(() => {
    if (!active || w === undefined || s === undefined || e === undefined || n === undefined) {
      return null;
    }
    if (zoom === undefined || zoom < WIKI_MIN_ZOOM) return null;
    const bbox: [number, number, number, number] = [w, s, e, n];
    return { bbox, ...wikiCellsForBbox(bbox, WIKI_MAX_CELLS_PER_VIEW) };
  }, [active, w, s, e, n, zoom]);

  const cellsKey = plan?.cells.join("|") ?? "";
  // Se lee en cada render; `net.version` fuerza el re-render tras cada respuesta.
  const hasMissing = plan ? wikiMissingCells(plan.cells, (k) => cellCache.has(k)).length > 0 : false;

  useEffect(() => {
    if (!cellsKey) return;
    const missing = wikiMissingCells(cellsKey.split("|"), (k) => cellCache.has(k));
    if (missing.length === 0) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      void (async () => {
        setNet((x) => ({ ...x, status: "loading", key: cellsKey }));
        for (const k of missing) {
          try {
            const res = await fetch(buildGeosearchUrl(wikiCellCenter(k)), {
              signal: ctrl.signal,
              headers: { "Api-User-Agent": WIKI_API_USER_AGENT },
            });
            if (res.status === 429 || res.status >= 500) {
              setNet((x) => ({ ...x, status: "busy", key: cellsKey }));
              return;
            }
            if (!res.ok) {
              setNet((x) => ({ ...x, status: "error", key: cellsKey }));
              return;
            }
            cellCache.set(k, parseWikiGeosearch(await res.json()));
            setNet((x) => ({ status: "done", version: x.version + 1, key: cellsKey }));
          } catch {
            if (ctrl.signal.aborted) return;
            setNet((x) => ({ ...x, status: "error", key: cellsKey }));
            return;
          }
        }
      })();
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [cellsKey]);

  const places = useMemo(() => {
    if (!plan) return EMPTY;
    const seen = new Set<number>();
    const all: WikiPlace[] = [];
    for (const k of plan.cells) {
      for (const p of cellCache.get(k) ?? EMPTY) {
        if (seen.has(p.pageId)) continue;
        seen.add(p.pageId);
        all.push(p);
      }
    }
    return selectWikiHighlights(all, plan.bbox);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, net.version]);

  let status: WikiHighlightsStatus;
  if (!plan) status = "idle";
  else if (!hasMissing) status = "ready";
  else if (net.key !== cellsKey || net.status === "done") status = "loading";
  else status = net.status;

  return { places, status, truncated: plan?.truncated ?? false };
}
