"use client";

import { EMPTY_LAYER_RESULT, type ExploreLayer } from "./types";

// Contrato (ver types.ts): hook llamado en cada render; `markers` con referencia estable;
// `sheet` es el contenido de la hoja para `selectedId`; datos con `view` sólo si `active`,
// sin polling; «Agregar al viaje» con `useTripDraft()`. Cambios al contrato: comentar en #2.

/** Stub de RB-5. RB-6 (#8) lo reemplaza: lugares con audioguía, `pending`/`visited`. */
export const useGuidesLayer: ExploreLayer = () => EMPTY_LAYER_RESULT;
