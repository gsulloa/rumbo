import { test } from "node:test";
import assert from "node:assert/strict";
import { canNest, flattenRoute, flattenTrip, validateRouteGraph } from "./route-tree.ts";
import type { RouteItemRef, RouteNode } from "./route-tree.ts";

const place = (id: string): RouteItemRef => ({ kind: "place", placeId: id });
const route = (id: string): RouteItemRef => ({ kind: "route", routeId: id });
const node = (id: string, items: RouteItemRef[]): RouteNode => ({
  id,
  name: id.toUpperCase(),
  items,
});

test("grafo válido no produce errores", () => {
  const routes = [
    node("a", [place("p1"), place("p2"), route("b")]),
    node("b", [place("p3")]),
  ];
  assert.deepEqual(validateRouteGraph(routes), []);
});

test("detecta auto-referencia", () => {
  const errors = validateRouteGraph([node("a", [route("a")])]);
  assert.ok(errors.some((e) => e.code === "self-reference" && e.routeId === "a"));
});

test("detecta un único ciclo A→B→A", () => {
  const errors = validateRouteGraph([
    node("a", [route("b")]),
    node("b", [route("a")]),
  ]);
  const cycles = errors.filter((e) => e.code === "cycle");
  assert.equal(cycles.length, 1);
  assert.deepEqual(cycles[0].path, ["a", "b", "a"]);
});

test("profundidad 2: too-deep por defecto, válido con maxDepth 2", () => {
  const routes = [
    node("a", [route("b")]),
    node("b", [route("c")]),
    node("c", [place("p")]),
  ];
  const errors = validateRouteGraph(routes);
  const deep = errors.find((e) => e.code === "too-deep");
  assert.ok(deep);
  assert.equal(deep.routeId, "a");
  assert.deepEqual(deep.path, ["a", "b", "c"]);
  assert.deepEqual(validateRouteGraph(routes, { maxDepth: 2 }), []);
});

test("detecta padre anidado", () => {
  const errors = validateRouteGraph([
    node("a", [route("b")]),
    node("b", [route("c")]),
    node("c", [place("p")]),
  ]);
  const nested = errors.find((e) => e.code === "nested-parent");
  assert.ok(nested);
  assert.deepEqual(nested.path, ["a", "b"]);
});

test("detecta ítem duplicado", () => {
  const errors = validateRouteGraph([node("a", [place("p1"), place("p1")])]);
  const dups = errors.filter((e) => e.code === "duplicate-item");
  assert.equal(dups.length, 1);
  assert.equal(dups[0].itemId, "p1");
});

test("canNest respeta un nivel de anidamiento", () => {
  const routes = [
    node("a", [place("p1")]),
    node("b", [place("p2")]),
    node("c", [route("b")]),
  ];
  assert.equal(canNest("a", "b", routes), true);
  assert.equal(canNest("a", "a", routes), false);
  assert.equal(canNest("a", "c", routes), false);
  assert.equal(canNest("c", "a", routes), true);
  assert.equal(canNest("b", "a", routes), false);
  assert.equal(canNest("a", "x", routes), false);
});

test("flattenRoute aplana rutas anidadas", () => {
  const routes = [
    node("a", [place("p1"), route("b"), place("p4")]),
    node("b", [place("p2"), place("p3")]),
  ];
  const r = flattenRoute("a", routes);
  assert.deepEqual(
    r.stops.map((s) => s.placeId),
    ["p1", "p2", "p3", "p4"],
  );
  assert.deepEqual(
    r.stops.map((s) => s.path),
    [["a"], ["a", "b"], ["a", "b"], ["a"]],
  );
  assert.deepEqual(r.duplicates, []);
});

test("flattenTrip deduplica por primera aparición", () => {
  const routes = [node("r", [place("x"), place("y")])];
  const r = flattenTrip([place("x"), route("r")], routes);
  assert.deepEqual(r.stops, [
    { placeId: "x", path: [] },
    { placeId: "y", path: ["r"] },
  ]);
  assert.deepEqual(r.duplicates, [{ placeId: "x", path: ["r"] }]);
});

test("flattenTrip informa rutas inexistentes sin lanzar", () => {
  const r = flattenTrip([route("zz")], []);
  assert.deepEqual(r.missingRouteIds, ["zz"]);
  assert.deepEqual(r.stops, []);
});

test("flattenRoute termina ante un ciclo", () => {
  const routes = [
    node("a", [place("p1"), route("b")]),
    node("b", [place("p2"), route("a")]),
  ];
  const r = flattenRoute("a", routes);
  assert.deepEqual(
    r.stops.map((s) => s.placeId),
    ["p1", "p2"],
  );
});
