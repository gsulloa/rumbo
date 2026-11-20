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
  const [net, setNet] = useState<{ status: "loading" | "busy" | "error" | "done"; version: number }>(
    { status: "done", version: 0 },
  );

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

  const missingKey = useMemo(
    () => (plan ? plan.cells.filter((k) => !cellCache.has(k)).join("|") : ""),
    // `net.version` fuerza releer la caché tras cada respuesta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plan, net.version],
  );
  const cellsKey = plan?.cells.join("|") ?? "";

  useEffect(() => {
    if (!missingKey) return;
    const missing = missingKey.split("|");
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      void (async () => {
        setNet((x) => ({ ...x, status: "loading" }));
        for (const k of missing) {
          try {
            const res = await fetch(buildGeosearchUrl(wikiCellCenter(k)), {
              signal: ctrl.signal,
              headers: { "Api-User-Agent": WIKI_API_USER_AGENT },
            });
            if (res.status === 429 || res.status >= 500) {
              setNet((x) => ({ ...x, status: "busy" }));
              return;
            }
            if (!res.ok) {
              setNet((x) => ({ ...x, status: "error" }));
              return;
            }
            cellCache.set(k, parseWikiGeosearch(await res.json()));
            setNet((x) => ({ status: "done", version: x.version + 1 }));
          } catch {
            if (ctrl.signal.aborted) return;
            setNet((x) => ({ ...x, status: "error" }));
            return;
          }
        }
      })();
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [cellsKey, missingKey]);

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
  else if (!missingKey) status = "ready";
  else status = net.status === "done" ? "loading" : net.status;

  return { places, status, truncated: plan?.truncated ?? false };
}
