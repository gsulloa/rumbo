// Hit-test táctil del mapa: lógica pura (sin maplibre ni React; la carga `node --test`).

/** Margen extra alrededor del círculo pintado. */
export const HIT_SLOP_PX = 16;
/** Radio táctil mínimo: 44×44 px efectivos. */
export const HIT_MIN_RADIUS_PX = 22;
/** Semilado de la caja de queryRenderedFeatures (≥ radio máx. 22 + slop 16). */
export const HIT_QUERY_HALF_PX = 40;

/** Radio de los clusters según point_count: <10 → 14, <50 → 18, resto → 22. */
export const CLUSTER_RADIUS_STEPS = {
  base: 14,
  mid: 18,
  large: 22,
  midFrom: 10,
  largeFrom: 50,
} as const;

export function clusterRadiusPx(pointCount: number): number {
  const s = CLUSTER_RADIUS_STEPS;
  if (pointCount >= s.largeFrom) return s.large;
  if (pointCount >= s.midFrom) return s.mid;
  return s.base;
}

/** Expresión MapLibre equivalente a clusterRadiusPx. */
export const CLUSTER_RADIUS_EXPR: unknown[] = [
  "step",
  ["get", "point_count"],
  CLUSTER_RADIUS_STEPS.base,
  CLUSTER_RADIUS_STEPS.midFrom,
  CLUSTER_RADIUS_STEPS.mid,
  CLUSTER_RADIUS_STEPS.largeFrom,
  CLUSTER_RADIUS_STEPS.large,
];

export type HitCandidate<T> = { x: number; y: number; radius: number; item: T };

/**
 * Candidato tocado o null. Alcance de cada uno: max(radius + HIT_SLOP_PX, HIT_MIN_RADIUS_PX).
 * Gana el de menor max(0, d − radius); si empatan, el de menor d; si persiste, el primero.
 */
export function pickNearestHit<T>(
  point: { x: number; y: number },
  candidates: readonly HitCandidate<T>[],
): T | null {
  let best: { item: T; edge: number; d: number } | null = null;
  for (const c of candidates) {
    const radius = Number.isFinite(c.radius) && c.radius > 0 ? c.radius : 0;
    const d = Math.hypot(point.x - c.x, point.y - c.y);
    if (d > Math.max(radius + HIT_SLOP_PX, HIT_MIN_RADIUS_PX)) continue;
    const edge = Math.max(0, d - radius);
    if (!best || edge < best.edge || (edge === best.edge && d < best.d)) {
      best = { item: c.item, edge, d };
    }
  }
  return best ? best.item : null;
}
