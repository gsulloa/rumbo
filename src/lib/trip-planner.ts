/**
 * Planificador de viajes: ordena lugares sueltos y bloques (rutas aplanadas de
 * orden interno fijo) minimizando caminata + visitas.
 *
 * Algoritmo: vecino más cercano (desde `start`, o el mejor de todos los inicios)
 * -> 2-opt + or-opt de 1 ítem con costo completo hasta no mejorar -> recorte por
 * presupuesto quitando el ítem de mayor ahorro (nunca `mustInclude`) y
 * re-optimizando. Determinista: se ordena y desempata por `id`.
 *
 * Costo asimétrico: un bloque se entra por su primera parada y se sale por la
 * última; la transición i -> j va de la salida de i a la entrada de j. El camino
 * es abierto (no vuelve al inicio) y `start`, si existe, es fijo.
 */
import {
  DEFAULT_DETOUR_FACTOR,
  DEFAULT_WALKING_SPEED_KMH,
  haversineMeters,
  walkMinutes,
} from "./geo.ts";
import type { LatLng } from "./geo.ts";
import { estimateStopsMinutes } from "./duration.ts";

export const START_LEG_ID = "__start__";

export type PlanStop = {
  placeId: string;
  lat: number;
  lng: number;
  visitMinutes: number;
};
export type PlanPlaceItem = {
  kind: "place";
  id: string;
  lat: number;
  lng: number;
  visitMinutes: number;
};
export type PlanBlockItem = {
  kind: "block";
  id: string;
  stops: readonly PlanStop[];
};
export type PlanItem = PlanPlaceItem | PlanBlockItem;

export type PlanTripInput = {
  items: readonly PlanItem[];
  start?: LatLng;
  budgetMinutes?: number;
  walkingSpeedKmh?: number;
  detourFactor?: number;
  mustInclude?: readonly string[];
};

export type PlanLeg = {
  from: string;
  to: string;
  meters: number;
  walkMinutes: number;
};
export type TripPlan = {
  orderedItemIds: string[];
  legs: PlanLeg[];
  /** Invariante: Σ legs.walkMinutes + Σ caminata interna de los bloques incluidos. */
  totalWalkMinutes: number;
  totalVisitMinutes: number;
  totalMinutes: number;
  excludedItemIds: string[];
  fitsBudget: boolean;
};

const EPS = 1e-9;
const MAX_PASSES = 100;

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function moveItem(arr: readonly number[], from: number, to: number): number[] {
  const copy = [...arr];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

/** 2-opt + or-opt de 1 ítem sobre índices, con costo completo, hasta no mejorar. */
export function improveSequence(
  seq: readonly number[],
  cost: (s: readonly number[]) => number,
): number[] {
  const n = seq.length;
  let current = [...seq];
  let currentCost = cost(current);
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let improved = false;
    for (let i = 0; i < n - 1; i++) {
      for (let k = i + 1; k < n; k++) {
        const cand = [
          ...current.slice(0, i),
          ...current.slice(i, k + 1).reverse(),
          ...current.slice(k + 1),
        ];
        const c = cost(cand);
        if (c < currentCost - EPS) {
          current = cand;
          currentCost = c;
          improved = true;
        }
      }
    }
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const cand = moveItem(current, i, j);
        const c = cost(cand);
        if (c < currentCost - EPS) {
          current = cand;
          currentCost = c;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  return current;
}

/** Ordena ítems (lugares y bloques) y recorta al presupuesto de minutos. */
export function planTrip(input: PlanTripInput): TripPlan {
  const { start, budgetMinutes } = input;
  const speed = input.walkingSpeedKmh ?? DEFAULT_WALKING_SPEED_KMH;
  const detour = input.detourFactor ?? DEFAULT_DETOUR_FACTOR;

  // Preparación
  const ids = new Set<string>();
  for (const item of input.items) {
    if (ids.has(item.id)) {
      throw new Error(`planTrip: id de ítem duplicado: ${item.id}`);
    }
    ids.add(item.id);
  }
  const byId = (a: PlanItem, b: PlanItem) => compareIds(a.id, b.id);
  const excluded: string[] = input.items
    .filter((i) => i.kind === "block" && i.stops.length === 0)
    .sort(byId)
    .map((i) => i.id);
  const items = input.items
    .filter((i) => !(i.kind === "block" && i.stops.length === 0))
    .sort(byId);

  const n = items.length;
  const entry: LatLng[] = [];
  const exit: LatLng[] = [];
  const internalWalk: number[] = [];
  const visit: number[] = [];
  const fixed: number[] = [];
  for (const item of items) {
    if (item.kind === "place") {
      entry.push({ lat: item.lat, lng: item.lng });
      exit.push({ lat: item.lat, lng: item.lng });
      internalWalk.push(0);
      visit.push(item.visitMinutes);
    } else {
      const first = item.stops[0];
      const last = item.stops[item.stops.length - 1];
      const e = estimateStopsMinutes(item.stops, {
        walkingSpeedKmh: speed,
        detourFactor: detour,
      });
      entry.push({ lat: first.lat, lng: first.lng });
      exit.push({ lat: last.lat, lng: last.lng });
      internalWalk.push(e.walkMinutes);
      visit.push(e.visitMinutes);
    }
    fixed.push(internalWalk[internalWalk.length - 1] + visit[visit.length - 1]);
  }

  const transfer: number[][] = [];
  for (let i = 0; i < n; i++) {
    const row: number[] = [];
    for (let j = 0; j < n; j++) {
      row.push(
        i === j ? 0 : walkMinutes(haversineMeters(exit[i], entry[j]), speed, detour),
      );
    }
    transfer.push(row);
  }
  const fromStart: number[] = start
    ? entry.map((e) => walkMinutes(haversineMeters(start, e), speed, detour))
    : [];

  const sequenceCost = (seq: readonly number[]): number => {
    let total = start && seq.length ? fromStart[seq[0]] : 0;
    for (let k = 0; k < seq.length; k++) {
      total += fixed[seq[k]];
      if (k < seq.length - 1) total += transfer[seq[k]][seq[k + 1]];
    }
    return total;
  };

  const nearestNeighbor = (first: number | null): number[] => {
    const visited = new Array<boolean>(n).fill(false);
    const seq: number[] = [];
    let cur = first;
    if (cur !== null) {
      visited[cur] = true;
      seq.push(cur);
    }
    while (seq.length < n) {
      let best = -1;
      let bestCost = Infinity;
      for (let j = 0; j < n; j++) {
        if (visited[j]) continue;
        const c = cur === null ? fromStart[j] : transfer[cur][j];
        if (c < bestCost) {
          bestCost = c;
          best = j;
        }
      }
      visited[best] = true;
      seq.push(best);
      cur = best;
    }
    return seq;
  };

  let seq: number[] = [];
  if (n > 0) {
    let initial: number[];
    if (start) {
      initial = nearestNeighbor(null);
    } else {
      initial = nearestNeighbor(0);
      let bestCost = sequenceCost(initial);
      for (let f = 1; f < n; f++) {
        const cand = nearestNeighbor(f);
        const c = sequenceCost(cand);
        if (c < bestCost) {
          bestCost = c;
          initial = cand;
        }
      }
    }
    seq = improveSequence(initial, sequenceCost);

    // Presupuesto
    const mustSet = new Set(input.mustInclude ?? []);
    while (budgetMinutes !== undefined && sequenceCost(seq) > budgetMinutes + EPS) {
      const baseCost = sequenceCost(seq);
      let bestPos = -1;
      let bestSaving = -Infinity;
      for (let pos = 0; pos < seq.length; pos++) {
        const idx = seq[pos];
        if (mustSet.has(items[idx].id)) continue;
        const without = seq.filter((_, p) => p !== pos);
        const saving = baseCost - sequenceCost(without);
        if (
          saving > bestSaving + EPS ||
          (Math.abs(saving - bestSaving) <= EPS &&
            bestPos >= 0 &&
            compareIds(items[idx].id, items[seq[bestPos]].id) < 0)
        ) {
          bestSaving = saving;
          bestPos = pos;
        }
      }
      if (bestPos < 0) break;
      excluded.push(items[seq[bestPos]].id);
      seq = improveSequence(
        seq.filter((_, p) => p !== bestPos),
        sequenceCost,
      );
    }
  }

  // Salida
  const legs: PlanLeg[] = [];
  if (start && seq.length > 0) {
    const meters = haversineMeters(start, entry[seq[0]]);
    legs.push({
      from: START_LEG_ID,
      to: items[seq[0]].id,
      meters,
      walkMinutes: walkMinutes(meters, speed, detour),
    });
  }
  for (let k = 0; k < seq.length - 1; k++) {
    const meters = haversineMeters(exit[seq[k]], entry[seq[k + 1]]);
    legs.push({
      from: items[seq[k]].id,
      to: items[seq[k + 1]].id,
      meters,
      walkMinutes: walkMinutes(meters, speed, detour),
    });
  }
  const totalWalkMinutes =
    legs.reduce((s, l) => s + l.walkMinutes, 0) +
    seq.reduce((s, i) => s + internalWalk[i], 0);
  const totalVisitMinutes = seq.reduce((s, i) => s + visit[i], 0);
  const totalMinutes = totalWalkMinutes + totalVisitMinutes;

  return {
    orderedItemIds: seq.map((i) => items[i].id),
    legs,
    totalWalkMinutes,
    totalVisitMinutes,
    totalMinutes,
    excludedItemIds: excluded,
    fitsBudget: budgetMinutes === undefined || totalMinutes <= budgetMinutes + EPS,
  };
}
