import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildItinerary,
  draftToTripItems,
  optimizeTrip,
  placesInBbox,
  routesInBbox,
  type ItineraryPlace,
} from "./trip-itinerary.ts";
import type { RouteNode, TripItemRef } from "./route-tree.ts";

const mk = (id: string, lat: number, lng: number, hasGuide = false): ItineraryPlace => ({
  id,
  name: id,
  lat,
  lng,
  visitMinutes: 20,
  hasGuide,
});
const places = [
  mk("alcazar", 39.8581, -4.0208, true),
  mk("san-juan", 39.8597, -4.0317),
  mk("transito", 39.8566, -4.0283, true),
  mk("catedral", 39.8569, -4.0237),
  mk("santa-maria-blanca", 39.8582, -4.0298, true),
];
const placesById = new Map(places.map((p) => [p.id, p]));
const juderia: RouteNode = {
  id: "juderia",
  name: "Judería",
  items: [
    { kind: "place", placeId: "transito" },
    { kind: "place", placeId: "catedral" },
    { kind: "place", placeId: "santa-maria-blanca" },
  ],
};
const routes = [juderia];
const pl = (placeId: string): TripItemRef => ({ kind: "place", placeId });
const rt: TripItemRef = { kind: "route", routeId: "juderia" };
const input: TripItemRef[] = [pl("alcazar"), rt, pl("san-juan")];
const keyOf = (i: TripItemRef) => (i.kind === "place" ? i.placeId : i.routeId);

test("bloque intacto con 180 min", () => {
  const r = optimizeTrip(input, routes, placesById, { budgetMinutes: 180 });
  assert.equal(r.excluded.length, 0);
  const it = buildItinerary(r.items, routes, placesById);
  const ids = it.stops.map((s) => s.id);
  const i = ids.indexOf("transito");
  assert.deepEqual(ids.slice(i, i + 3), ["transito", "catedral", "santa-maria-blanca"]);
  assert.equal(it.totalVisitMinutes, 100);
  assert.ok(Math.abs(it.totalMinutes - (it.totalWalkMinutes + it.totalVisitMinutes)) < 1e-9);
  assert.ok(it.totalMinutes <= 180);
  const sum = it.entries.reduce((a, e) => a + e.walkInMinutes + e.minutes, 0);
  assert.ok(Math.abs(sum - it.totalMinutes) < 1e-9);
});

test("presupuesto de 60 min excluye y no parte la ruta", () => {
  const r = optimizeTrip(input, routes, placesById, { budgetMinutes: 60 });
  assert.ok(r.excluded.length >= 1);
  const all = [...r.items, ...r.excluded].map(keyOf).sort();
  assert.deepEqual(all, input.map(keyOf).sort());
  assert.ok(buildItinerary(r.items, routes, placesById).totalMinutes <= 60 + 1e-6);
  const routeIn = r.items.some((i) => i.kind === "route");
  const routeOut = r.excluded.some((i) => i.kind === "route");
  assert.ok(routeIn !== routeOut);
});

test("duplicado suelto + ruta se cuenta una vez", () => {
  const it = buildItinerary([pl("transito"), rt], routes, placesById);
  assert.deepEqual(
    it.duplicates.map((d) => [d.placeId, d.number]),
    [["transito", 1]],
  );
  assert.equal(it.entries[1].stops[0].duplicate, true);
  assert.equal(it.totalVisitMinutes, 60);
  assert.equal(it.stops.length, 3);
});

test("partida", () => {
  const start = { lat: 39.85, lng: -4.03 };
  const withStart = buildItinerary([pl("alcazar")], routes, placesById, { start });
  assert.ok(withStart.entries[0].stops[0].walkFromPrevMinutes > 0);
  const without = buildItinerary([pl("alcazar")], routes, placesById);
  assert.equal(without.entries[0].stops[0].walkFromPrevMinutes, 0);
});

test("reordenar a mano recalcula", () => {
  const a = buildItinerary(input, routes, placesById);
  const b = buildItinerary([...input].reverse(), routes, placesById);
  assert.notEqual(a.totalWalkMinutes, b.totalWalkMinutes);
  assert.equal(a.totalVisitMinutes, b.totalVisitMinutes);
});

test("routesInBbox", () => {
  assert.deepEqual(routesInBbox(routes, placesById, [-4.05, 39.85, -4.005, 39.875]), ["juderia"]);
  assert.deepEqual(routesInBbox(routes, placesById, [-0.432, 39.43, -0.32, 39.505]), []);
  assert.deepEqual(routesInBbox(routes, placesById, null), ["juderia"]);
});

test("placesInBbox", () => {
  assert.equal(placesInBbox(places, null).length, 5);
  assert.equal(placesInBbox(places, [-0.432, 39.43, -0.32, 39.505]).length, 0);
  assert.equal(placesInBbox(places, [-4.05, 39.85, -4.005, 39.875]).length, 5);
});

test("draftToTripItems", () => {
  const r = draftToTripItems(
    [
      { kind: "place", id: "alcazar" },
      { kind: "place", id: "nope" },
      { kind: "place", id: "alcazar" },
      { kind: "route", id: "juderia" },
    ],
    new Set(["alcazar"]),
    new Set(["juderia"]),
  );
  assert.deepEqual(r.items, [pl("alcazar"), rt]);
  assert.equal(r.dropped, 2);
});

test("optimizeTrip con ruta vacía o lugar desconocido", () => {
  const empty: RouteNode = { id: "vacia", name: "Vacía", items: [] };
  const items: TripItemRef[] = [
    { kind: "route", routeId: "vacia" },
    pl("ghost"),
    pl("alcazar"),
  ];
  const r = optimizeTrip(items, [...routes, empty], placesById, { budgetMinutes: 600 });
  assert.equal(r.excluded.length, 0);
  assert.equal(r.items.length, 3);
  assert.deepEqual(r.items[0], pl("alcazar"));
});
