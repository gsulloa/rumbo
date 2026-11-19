import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TRIP_DRAFT_MAX_ITEMS,
  emptyTripDraft,
  formatTripDraftSummary,
  parseTripDraft,
  tripDraftReducer,
  type TripDraft,
} from "./trip-draft.ts";

const place = { kind: "place", id: "p1", name: "Catedral" } as const;
const route = { kind: "route", id: "r1", name: "Centro" } as const;

test("agregar lugar y ruta", () => {
  let d = tripDraftReducer(emptyTripDraft(), { type: "add", item: place });
  d = tripDraftReducer(d, { type: "add", item: route });
  assert.deepEqual(d.items, [place, route]);
});

test("duplicado devuelve la misma referencia", () => {
  const d = tripDraftReducer(emptyTripDraft(), { type: "add", item: place });
  assert.equal(tripDraftReducer(d, { type: "add", item: place }), d);
});

test("mismo id con distinto kind se agrega", () => {
  const d = tripDraftReducer(emptyTripDraft(), { type: "add", item: place });
  const d2 = tripDraftReducer(d, { type: "add", item: { kind: "route", id: "p1", name: "X" } });
  assert.equal(d2.items.length, 2);
});

test("quitar, y quitar inexistente", () => {
  const d = tripDraftReducer(emptyTripDraft(), { type: "add", item: place });
  assert.equal(tripDraftReducer(d, { type: "remove", kind: "place", id: "zz" }), d);
  assert.equal(tripDraftReducer(d, { type: "remove", kind: "place", id: "p1" }).items.length, 0);
});

test("setDestination y clear", () => {
  const dest = { name: "Valencia", center: { lat: 39.47, lng: -0.37 }, bbox: [-0.42, 39.44, -0.33, 39.5] as [number, number, number, number] };
  let d = tripDraftReducer(emptyTripDraft(), { type: "add", item: place });
  d = tripDraftReducer(d, { type: "setDestination", destination: dest });
  assert.deepEqual(d.destination, dest);
  d = tripDraftReducer(d, { type: "clear" });
  assert.deepEqual(d, emptyTripDraft());
});

test("límite de ítems", () => {
  let d: TripDraft = emptyTripDraft();
  for (let i = 0; i < TRIP_DRAFT_MAX_ITEMS; i++) {
    d = tripDraftReducer(d, { type: "add", item: { kind: "place", id: `p${i}`, name: "n" } });
  }
  assert.equal(d.items.length, TRIP_DRAFT_MAX_ITEMS);
  assert.equal(tripDraftReducer(d, { type: "add", item: place }), d);
});

test("parseTripDraft inválido devuelve vacío", () => {
  assert.deepEqual(parseTripDraft(null), emptyTripDraft());
  assert.deepEqual(parseTripDraft("x"), emptyTripDraft());
  assert.deepEqual(parseTripDraft({ version: 2, destination: null, items: [] }), emptyTripDraft());
  assert.deepEqual(
    parseTripDraft({ version: 1, destination: null, items: [{ kind: "place", id: "a" }] }),
    emptyTripDraft(),
  );
});

test("parseTripDraft deduplica", () => {
  const d = parseTripDraft({ version: 1, destination: null, items: [place, place, route] });
  assert.deepEqual(d.items, [place, route]);
});

test("formatTripDraftSummary", () => {
  const mk = (p: number, r: number): TripDraft => ({
    version: 1,
    destination: null,
    items: [
      ...Array.from({ length: p }, (_, i) => ({ kind: "place" as const, id: `p${i}`, name: "n" })),
      ...Array.from({ length: r }, (_, i) => ({ kind: "route" as const, id: `r${i}`, name: "n" })),
    ],
  });
  assert.equal(formatTripDraftSummary(mk(1, 0)), "1 lugar");
  assert.equal(formatTripDraftSummary(mk(3, 1)), "3 lugares · 1 ruta");
  assert.equal(formatTripDraftSummary(mk(0, 2)), "2 rutas");
  assert.equal(formatTripDraftSummary(mk(0, 0)), "");
});
