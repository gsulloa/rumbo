import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatDistance,
  libraryHref,
  mergeSources,
  parseLibraryFilters,
  sortByDistance,
} from "./library.ts";

const virgen = { lat: 39.4765, lng: -0.3753 };

test("formatDistance", () => {
  assert.equal(formatDistance(347), "350 m");
  assert.equal(formatDistance(1234), "1,2 km");
  assert.equal(formatDistance(0), "0 m");
});

test("sortByDistance ordena sin mutar", () => {
  const items = [
    { id: "far", lat: 39.48, lng: -0.35 },
    { id: "near", lat: 39.4766, lng: -0.3754 },
    { id: "mid", lat: 39.4753, lng: -0.3753 },
  ];
  const sorted = sortByDistance(items, virgen);
  assert.deepEqual(
    sorted.map((i) => i.id),
    ["near", "mid", "far"],
  );
  assert.deepEqual(
    items.map((i) => i.id),
    ["far", "near", "mid"],
  );
  assert.ok(sorted[0].distanceMeters < sorted[1].distanceMeters);
});

test("sortByDistance mantiene el orden en empates", () => {
  const items = [
    { id: "a", lat: 39.47, lng: -0.37 },
    { id: "b", lat: 39.47, lng: -0.37 },
  ];
  assert.deepEqual(
    sortByDistance(items, virgen).map((i) => i.id),
    ["a", "b"],
  );
});

test("parseLibraryFilters", () => {
  assert.deepEqual(parseLibraryFilters({ guia: "x", estado: "visitados", q: "  torre " }), {
    view: undefined,
    q: "torre",
    guide: undefined,
    status: "visitados",
  });
  assert.equal(parseLibraryFilters({ q: "   " }).q, undefined);
  assert.equal(parseLibraryFilters({ ver: "catalogo" }).view, "catalogo");
  assert.equal(parseLibraryFilters({ ver: "x" }).view, undefined);
  assert.equal(
    libraryHref({ view: "catalogo" }, { status: "visitados" }),
    "/lugares?ver=catalogo&estado=visitados",
  );
});

test("mergeSources deduplica y descarta no https", () => {
  const out = mergeSources(
    [
      { title: "A", url: "https://a.example/x" },
      { title: "H", url: "http://h.example" },
    ],
    [
      { title: "A2", url: "https://a.example/x" },
      { title: "J", url: "javascript:alert(1)" },
      { title: "B", url: "https://b.example" },
    ],
  );
  assert.deepEqual(
    out.map((s) => s.title),
    ["A", "B"],
  );
});
