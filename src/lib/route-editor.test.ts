import { test } from "node:test";
import assert from "node:assert/strict";
import { moveItem, nestableRouteIds, orderByProximity, type EditorPlace } from "./route-editor.ts";
import type { RouteItemRef, RouteNode } from "./route-tree.ts";

const place = (id: string): RouteItemRef => ({ kind: "place", placeId: id });
const route = (id: string): RouteItemRef => ({ kind: "route", routeId: id });
const node = (id: string, items: RouteItemRef[]): RouteNode => ({ id, name: id, items });

test("moveItem sube/baja y no cambia en los bordes", () => {
  assert.deepEqual(moveItem(["a", "b", "c"], 1, -1), ["b", "a", "c"]);
  assert.deepEqual(moveItem(["a", "b", "c"], 1, 1), ["a", "c", "b"]);
  assert.deepEqual(moveItem(["a", "b", "c"], 0, -1), ["a", "b", "c"]);
  assert.deepEqual(moveItem(["a", "b", "c"], 2, 1), ["a", "b", "c"]);
});

test("nestableRouteIds respeta un nivel de anidamiento", () => {
  const routes = [node("A", [place("p1"), place("p2")]), node("B", [place("p3"), route("A")])];
  assert.deepEqual(nestableRouteIds(routes, null, []), ["A"]);
  assert.deepEqual(nestableRouteIds(routes, "A", []), []);
  assert.deepEqual(nestableRouteIds(routes, "B", routes[1].items), []);
});

test("orderByProximity ordena geográficamente y conserva ítems", () => {
  const mk = (id: string, lng: number): EditorPlace => ({
    id,
    name: id,
    lat: 0,
    lng,
    visitMinutes: 10,
  });
  const places = new Map([mk("p0", 0), mk("p2", 0.02), mk("p1", 0.01)].map((p) => [p.id, p]));
  const graph = [node("E", [])];
  const items = [place("p0"), place("p2"), place("p1"), route("E")];
  const result = orderByProximity(items, graph, places);
  assert.equal(result.length, 4);
  assert.deepEqual(result[3], route("E"));
  const ids = result.slice(0, 3).map((i) => (i.kind === "place" ? i.placeId : ""));
  assert.ok(
    ["p0,p1,p2", "p2,p1,p0"].includes(ids.join(",")),
    `orden inesperado: ${ids.join(",")}`,
  );
});
