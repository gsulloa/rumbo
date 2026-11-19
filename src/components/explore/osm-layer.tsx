"use client";

import { EMPTY_LAYER_RESULT, type ExploreLayer } from "./types";

// Contrato (ver types.ts): hook llamado en cada render; `markers` con referencia estable;
// `sheet` es el contenido de la hoja para `selectedId`; datos con `view` sólo si `active`,
// sin polling; «Agregar al viaje» con `useTripDraft()`. Cambios al contrato: comentar en #2.

/** Stub de RB-5. RB-12 (#15): POIs de Overpass (`external`), sólo a zoom >= 15. */
export const useOsmLayer: ExploreLayer = () => EMPTY_LAYER_RESULT;
