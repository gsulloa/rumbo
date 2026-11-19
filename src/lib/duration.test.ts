import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateRouteMinutes, estimateStopsMinutes } from "./duration.ts";
import { haversineMeters, walkMinutes } from "./geo.ts";
import type { RouteNode } from "./route-tree.ts";

test("0 paradas da todo en cero", () => {
  assert.deepEqual(estimateStopsMinutes([]), {
    walkMinutes: 0,
    visitMinutes: 0,
    totalMinutes: 0,
    legs: [],
  });
});

test("1 parada: sólo visita", () => {
  const e = estimateStopsMinutes([{ lat: 0, lng: 0, visitMinutes: 20 }]);
  assert.equal(e.totalMinutes, 20);
  assert.equal(e.legs.length, 0);
});

test("3 paradas en línea suman los tramos", () => {
  const stops = [0, 0.01, 0.02].map((lng) => ({ lat: 0, lng, visitMinutes: 5 }));
  const e = estimateStopsMinutes(stops);
  assert.equal(e.legs.length, 2);
  const expected =
    walkMinutes(haversineMeters(stops[0], stops[1])) +
    walkMinutes(haversineMeters(stops[1], stops[2]));
  assert.ok(Math.abs(e.walkMinutes - expected) < 1e-9);
  assert.equal(e.totalMinutes, e.walkMinutes + e.visitMinutes);
});

test("las opciones cambian la caminata", () => {
  const stops = [0, 0.01].map((lng) => ({ lat: 0, lng, visitMinutes: 0 }));
  const base = estimateStopsMinutes(stops);
  const fast = estimateStopsMinutes(stops, { walkingSpeedKmh: 9, detourFactor: 1 });
  assert.ok(fast.walkMinutes < base.walkMinutes);
});

const routes: RouteNode[] = [
  {
    id: "p",
    name: "P",
    items: [
      { kind: "place", placeId: "a" },
      { kind: "route", routeId: "c" },
      { kind: "place", placeId: "d" },
    ],
  },
  {
    id: "c",
    name: "C",
    items: [
      { kind: "place", placeId: "b" },
      { kind: "place", placeId: "c" },
    ],
  },
];
const places = [
  { id: "a", lat: 0, lng: 0, visitMinutes: 10 },
  { id: "b", lat: 0, lng: 0.01, visitMinutes: 20 },
  { id: "c", lat: 0, lng: 0.02, visitMinutes: 30 },
  { id: "d", lat: 0, lng: 0.03, visitMinutes: 40 },
];

test("estimateRouteMinutes aplana rutas hijas", () => {
  const e = estimateRouteMinutes("p", routes, places);
  assert.deepEqual(e.placeIds, ["a", "b", "c", "d"]);
  assert.equal(e.legs.length, 3);
  assert.equal(e.visitMinutes, 100);
  assert.equal(e.totalMinutes, e.walkMinutes + e.visitMinutes);
});

test("estimateRouteMinutes informa lugares faltantes", () => {
  const e = estimateRouteMinutes("p", routes, places.filter((p) => p.id !== "b"));
  assert.deepEqual(e.missingPlaceIds, ["b"]);
  assert.deepEqual(e.placeIds, ["a", "c", "d"]);
});
