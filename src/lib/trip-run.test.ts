import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildTripRun,
  guidedNeighbors,
  latestVisitByPlace,
  nextPendingPlaceId,
  resolveCurrentPlaceId,
  type RunVisit,
  type RunVisitStatus,
  type StopState,
} from "./trip-run.ts";
import type { RouteNode, TripItemRef } from "./route-tree.ts";
import type { ItineraryPlace } from "./trip-itinerary.ts";

const mk = (id: string, hasGuide = false): ItineraryPlace => ({
  id,
  name: id,
  lat: 39.85,
  lng: -4.02,
  visitMinutes: 20,
  hasGuide,
});
const places = [
  mk("alcazar", true),
  mk("san-juan"),
  mk("transito", true),
  mk("catedral"),
  mk("santa-maria-blanca", true),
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
const items: TripItemRef[] = [
  { kind: "place", placeId: "alcazar" },
  { kind: "route", routeId: "juderia" },
  { kind: "place", placeId: "san-juan" },
];
const v = (placeId: string, status: RunVisitStatus, iso: string): RunVisit => ({
  id: `${placeId}-${iso}`,
  placeId,
  status,
  visitedAt: new Date(iso),
  notes: null,
});
const st = (placeId: string, status: StopState["status"]): StopState => ({ placeId, status });

test("buildTripRun sin visitas", () => {
  const run = buildTripRun(items, [juderia], placesById, [], null);
  assert.deepEqual(
    run.stops.map((s) => s.place.id),
    ["alcazar", "transito", "catedral", "santa-maria-blanca", "san-juan"],
  );
  assert.deepEqual(
    run.stops.map((s) => s.number),
    [1, 2, 3, 4, 5],
  );
  assert.deepEqual(
    run.groups.map((g) => [g.kind, g.stops.length]),
    [
      ["place", 1],
      ["route", 3],
      ["place", 1],
    ],
  );
  assert.equal(run.groups[1].name, "Judería");
  assert.deepEqual(
    run.stops.slice(1, 4).map((s) => s.routeLabel),
    ["Judería", "Judería", "Judería"],
  );
  assert.equal(run.currentPlaceId, "alcazar");
  assert.equal(run.visitedCount, 0);
  assert.equal(run.completed, false);
});

test("ruta padre con hija: etiqueta Centro › Judería", () => {
  const centro: RouteNode = {
    id: "centro",
    name: "Centro",
    items: [
      { kind: "place", placeId: "alcazar" },
      { kind: "route", routeId: "juderia" },
    ],
  };
  const run = buildTripRun(
    [
      { kind: "route", routeId: "centro" },
      { kind: "place", placeId: "san-juan" },
    ],
    [centro, juderia],
    placesById,
    [],
    null,
  );
  const routeGroups = run.groups.filter((g) => g.key === "route:centro");
  assert.equal(routeGroups.length, 1);
  assert.equal(routeGroups[0].stops.length, 4);
  assert.equal(run.stops.find((s) => s.place.id === "catedral")?.routeLabel, "Centro › Judería");
});

test("lugar repetido aparece una vez (la primera)", () => {
  const run = buildTripRun(
    [{ kind: "place", placeId: "catedral" }, ...items.slice(1)],
    [juderia],
    placesById,
    [],
    null,
  );
  const ids = run.stops.map((s) => s.place.id);
  assert.equal(ids.filter((id) => id === "catedral").length, 1);
  assert.equal(ids[0], "catedral");
  assert.equal(run.stops[0].routeLabel, null);
});

test("lugar ausente en placesById se omite con numeración continua", () => {
  const without = new Map(places.filter((p) => p.id !== "transito").map((p) => [p.id, p]));
  const run = buildTripRun(items, [juderia], without, [], null);
  assert.equal(run.stops.length, 4);
  assert.deepEqual(
    run.stops.map((s) => s.number),
    [1, 2, 3, 4],
  );
});

test("latestVisitByPlace: la última gana", () => {
  const latest = latestVisitByPlace([
    v("alcazar", "skipped", "2026-01-01T10:00:00Z"),
    v("alcazar", "visited", "2026-01-01T11:00:00Z"),
  ]);
  assert.equal(latest.get("alcazar")?.status, "visited");
});

test("nextPendingPlaceId", () => {
  const ids = ["alcazar", "transito", "catedral", "santa-maria-blanca", "san-juan"];
  const a = ids.map((id) => st(id, id === "transito" || id === "catedral" ? "visited" : "pending"));
  assert.equal(nextPendingPlaceId(a, "catedral"), "santa-maria-blanca");
  assert.equal(nextPendingPlaceId(a, "san-juan"), "alcazar");
  assert.equal(nextPendingPlaceId(a.map((s) => ({ ...s, status: "visited" })), "catedral"), null);
});

test("resolveCurrentPlaceId", () => {
  const stops = [st("a", "visited"), st("b", "pending"), st("c", "pending")];
  assert.equal(resolveCurrentPlaceId(stops, "c"), "c");
  assert.equal(resolveCurrentPlaceId(stops, "zzz"), "b");
  assert.equal(resolveCurrentPlaceId(stops.map((s) => ({ ...s, status: "visited" })), null), "c");
  assert.equal(resolveCurrentPlaceId([], "a"), null);
});

test("guidedNeighbors", () => {
  const ids = ["alcazar", "transito", "catedral", "santa-maria-blanca", "san-juan"];
  const guided = new Set(["alcazar", "transito", "santa-maria-blanca"]);
  assert.deepEqual(guidedNeighbors(ids, "catedral", guided), {
    previous: "transito",
    next: "santa-maria-blanca",
  });
  assert.deepEqual(guidedNeighbors(ids, "alcazar", guided), { previous: null, next: "transito" });
  assert.deepEqual(guidedNeighbors(ids, null, guided), { previous: null, next: "alcazar" });
});

test("completed cuenta omitidas como hechas pero no como visitadas", () => {
  const visits = [
    v("alcazar", "visited", "2026-01-01T10:00:00Z"),
    v("transito", "visited", "2026-01-01T10:10:00Z"),
    v("catedral", "visited", "2026-01-01T10:20:00Z"),
    v("santa-maria-blanca", "skipped", "2026-01-01T10:30:00Z"),
    v("san-juan", "visited", "2026-01-01T10:40:00Z"),
  ];
  const run = buildTripRun(items, [juderia], placesById, visits, null);
  assert.equal(run.completed, true);
  assert.equal(run.visitedCount, 4);
  assert.equal(run.doneCount, 5);
});
