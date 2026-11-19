"use client";

import type { ReactNode } from "react";
import type { DestinationSearchProps } from "./types";

// Contrato (ver types.ts): llama `onSelect(destination)`; el explorer encuadra el bbox y
// guarda el destino en el borrador. Cambios al contrato: comentar en #2.

/** Stub de RB-5. RB-14 (#17): lista curada + Nominatim; llama `onSelect(destination)`. */
export function DestinationSearch(props: DestinationSearchProps): ReactNode {
  void props;
  return null;
}
