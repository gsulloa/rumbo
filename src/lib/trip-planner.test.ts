import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateStopsMinutes } from "./duration.ts";
import { haversineMeters } from "./geo.ts";
import { START_LEG_ID, improveSequence, planTrip } from "./trip-planner.ts";
import type { PlanBlockItem, PlanItem, PlanPlaceItem, PlanStop } from "./trip-planner.ts";

const p = (id: string, lat: number, lng: number, visit = 10): PlanPlaceItem => ({
  kind: "place",
  id,
  lat,
  lng,
  visitMinutes: visit,
});
const s = (placeId: string, lat: number, lng: number, visit = 10): PlanStop => ({
  placeId,
  lat,
  lng,
  visitMinutes: visit,
});

test("0 ítems", () => {
  const plan = planTrip({ items: [] });
  assert.deepEqual(plan.orderedItemIds, []);
  assert.deepEqual(plan.legs, []);
  assert.equal(plan.totalMinutes, 0);
  assert.equal(plan.fitsBudget, true);
});

test("1 ítem, con y sin start", () => {
  const plan = planTrip({ items: [p("a", 0, 0)] });
  assert.deepEqual(plan.orderedItemIds, ["a"]);
  assert.deepEqual(plan.legs, []);
  assert.equal(plan.totalMinutes, 10);
  const withStart = planTrip({ items: [p("a", 0, 0)], start: { lat: 0, lng: 0.01 } });
  assert.equal(withStart.legs.length, 1);
  assert.equal(withStart.legs[0].from, START_LEG_ID);
});

test("2-opt deshace cruces en un cuadrado", () => {
  const pts = [
    { lat: 0, lng: 0 },
    { lat: 0, lng: 0.01 },
    { lat: 0.01, lng: 0.01 },
    { lat: 0.01, lng: 0 },
  ];
  const cost = (seq: readonly number[]) => {
    let t = 0;
    for (let k = 0; k < seq.length - 1; k++) {
      t += haversineMeters(pts[seq[k]], pts[seq[k + 1]]);
    }
    return t;
  };
  const result = improveSequence([0, 2, 1, 3], cost);
  const side = haversineMeters(pts[0], pts[1]);
  assert.ok(Math.abs(cost(result) - 3 * side) / (3 * side) <= 0.005);
  for (let k = 0; k < result.length - 1; k++) {
    const d = haversineMeters(pts[result[k]], pts[result[k + 1]]);
    assert.ok(Math.abs(d - side) / side <= 0.005);
  }

  const plan = planTrip({
    items: [
      p("A", 0, 0, 0),
      p("B", 0, 0.01, 0),
      p("C", 0.01, 0.01, 0),
      p("D", 0.01, 0, 0),
    ],
    start: { lat: 0, lng: 0 },
  });
  assert.equal(plan.legs.length, 4);
  for (const leg of plan.legs.slice(1)) {
    assert.ok(Math.abs(leg.meters - side) / side <= 0.005);
  }
});

test("un bloque conserva su orden interno y se entra por su primera parada", () => {
  const stops = [s("s1", 0, 0.02), s("s2", 0, 0), s("s3", 0, 0.01)];
  const R: PlanBlockItem = { kind: "block", id: "R", stops };
  const x = p("x", 0, -0.01);
  const start = { lat: 0, lng: -0.011 };
  const plan = planTrip({ items: [R, x], start });
  const idx = plan.orderedItemIds.indexOf("R");
  const legTo = plan.legs.find((l) => l.to === "R");
  assert.ok(legTo);
  const from = idx === 0 ? start : { lat: x.lat, lng: x.lng };
  assert.equal(legTo.meters, haversineMeters(from, stops[0]));
  const legSum = plan.legs.reduce((a, l) => a + l.walkMinutes, 0);
  const expected = legSum + estimateStopsMinutes(stops).walkMinutes;
  assert.ok(Math.abs(plan.totalWalkMinutes - expected) < 1e-9);
});

const toledoItems = (): PlanItem[] => [
  p("B", 39.857, -4.016),
  {
    kind: "block",
    id: "R",
    stops: [
      s("r1", 39.859, -4.026),
      s("r2", 39.8585, -4.023),
      s("r3", 39.858, -4.02),
    ],
  },
  p("A", 39.86, -4.03),
];

test("caso Toledo: A, R, B", () => {
  const plan = planTrip({ items: toledoItems(), start: { lat: 39.8605, lng: -4.031 } });
  assert.deepEqual(plan.orderedItemIds, ["A", "R", "B"]);
  assert.equal(plan.totalVisitMinutes, 50);
  assert.equal(plan.totalMinutes, plan.totalWalkMinutes + plan.totalVisitMinutes);
});

const valencia = { lat: 39.47, lng: -0.376 };
const nearItems = () =>
  [0, 1, 2, 3].map((i) => p(`n${i}`, valencia.lat + i * 0.0018, valencia.lng));
const farItem = () => p("far", valencia.lat + 0.045, valencia.lng);

test("el presupuesto excluye el ítem más lejano", () => {
  const base = planTrip({ items: nearItems(), start: valencia }).totalMinutes;
  const plan = planTrip({
    items: [...nearItems(), farItem()],
    start: valencia,
    budgetMinutes: base + 1,
  });
  assert.deepEqual(plan.excludedItemIds, ["far"]);
  assert.equal(plan.fitsBudget, true);
  assert.ok(plan.totalMinutes <= base + 1);
});

test("mustInclude nunca se excluye", () => {
  const base = planTrip({ items: nearItems(), start: valencia }).totalMinutes;
  const plan = planTrip({
    items: [...nearItems(), farItem()],
    start: valencia,
    budgetMinutes: base + 1,
    mustInclude: ["far"],
  });
  assert.ok(plan.orderedItemIds.includes("far"));
  assert.ok(!plan.excludedItemIds.includes("far"));
});

test("es determinista e independiente del orden de entrada", () => {
  const start = { lat: 39.8605, lng: -4.031 };
  const a = planTrip({ items: toledoItems(), start });
  assert.deepEqual(planTrip({ items: toledoItems(), start }), a);
  assert.deepEqual(planTrip({ items: toledoItems().reverse(), start }), a);
});

test("un bloque vacío se excluye", () => {
  const plan = planTrip({
    items: [{ kind: "block", id: "E", stops: [] }, p("a", 0, 0)],
  });
  assert.deepEqual(plan.excludedItemIds, ["E"]);
  assert.deepEqual(plan.orderedItemIds, ["a"]);
});

test("ids duplicados lanzan error", () => {
  assert.throws(() => planTrip({ items: [p("a", 0, 0), p("a", 1, 1)] }));
});

test("30 ítems se planifican en menos de 100 ms", () => {
  let seed = 12345;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) % 2 ** 32;
    return seed / 2 ** 32;
  };
  const items = Array.from({ length: 30 }, (_, i) =>
    p(`i${String(i).padStart(2, "0")}`, 39.47 + (rnd() - 0.5) * 0.018, -0.376 + (rnd() - 0.5) * 0.023),
  );
  // Mejor de 3 corridas para tolerar ruido de CPU al correr tests en paralelo.
  let elapsed = Infinity;
  let plan = planTrip({ items, start: valencia });
  for (let run = 0; run < 3; run++) {
    const t0 = performance.now();
    plan = planTrip({ items, start: valencia });
    elapsed = Math.min(elapsed, performance.now() - t0);
  }
  assert.ok(elapsed < 100, `tardó ${elapsed} ms`);
  assert.equal(new Set(plan.orderedItemIds).size, 30);
});
