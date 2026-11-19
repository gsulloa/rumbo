"use client";

import { useSyncExternalStore } from "react";
import {
  TRIP_DRAFT_STORAGE_KEY,
  emptyTripDraft,
  hasTripDraftItem,
  parseTripDraft,
  tripDraftReducer,
  type TripDraft,
  type TripDraftAction,
  type TripDraftDestination,
  type TripDraftItem,
  type TripDraftItemKind,
} from "@/lib/trip-draft";

// Store de módulo compartido sobre localStorage. Los ids vienen del cliente: quien los
// consuma en el servidor (RB-13) debe validarlos contra el usuario.

const SERVER_SNAPSHOT = emptyTripDraft();
let cachedRaw: string | null | undefined;
let cachedDraft: TripDraft = SERVER_SNAPSHOT;
const listeners = new Set<() => void>();

function readRaw(): string | null {
  try {
    return localStorage.getItem(TRIP_DRAFT_STORAGE_KEY);
  } catch {
    return null;
  }
}

function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function getSnapshot(): TripDraft {
  const raw = readRaw();
  if (raw === cachedRaw) return cachedDraft;
  cachedDraft = raw ? parseTripDraft(safeJsonParse(raw)) : emptyTripDraft();
  cachedRaw = raw;
  return cachedDraft;
}

function notify() {
  for (const l of listeners) l();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === TRIP_DRAFT_STORAGE_KEY) cb();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

function dispatch(action: TripDraftAction) {
  const prev = getSnapshot();
  const next = tripDraftReducer(prev, action);
  if (next === prev) return;
  const raw = JSON.stringify(next);
  try {
    localStorage.setItem(TRIP_DRAFT_STORAGE_KEY, raw);
  } catch {
    // Almacenamiento no disponible: el borrador queda sólo en memoria.
  }
  cachedRaw = raw;
  cachedDraft = next;
  notify();
}

function addItem(item: TripDraftItem) {
  dispatch({ type: "add", item });
}
function removeItem(kind: TripDraftItemKind, id: string) {
  dispatch({ type: "remove", kind, id });
}
function setDestination(destination: TripDraftDestination | null) {
  dispatch({ type: "setDestination", destination });
}
function clear() {
  dispatch({ type: "clear" });
}

export function useTripDraft() {
  const draft = useSyncExternalStore(subscribe, getSnapshot, () => SERVER_SNAPSHOT);
  return {
    draft,
    addItem,
    removeItem,
    setDestination,
    clear,
    hasItem: (kind: TripDraftItemKind, id: string) => hasTripDraftItem(draft, kind, id),
  };
}
