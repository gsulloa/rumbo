import { test } from "node:test";
import assert from "node:assert/strict";
import {
  boundsOf,
  markerPaint,
  markersToFeatureCollection,
  pointFeatureCollection,
  routeLineFeatureCollection,
  routeStopsFeatureCollection,
  splitClusterMarkers,
} from "./map-geojson.ts";

test("markersToFeatureCollection: coordinates es [lng, lat]", () => {
  const fc = markersToFeatureCollection([
    { id: "a", lat: 39.47, lng: -0.37, label: "A", state: "pending" },
  ]);
  assert.deepEqual(fc.features[0].geometry.coordinates, [-0.37, 39.47]);
  assert.equal(fc.features[0].properties.id, "a");
  assert.equal(fc.features[0].properties.color, "#0F766E");
});

test("routeStopsFeatureCollection numera desde 1", () => {
  const fc = routeStopsFeatureCollection([
    { lat: 39.47, lng: -0.37 },
    { lat: 39.48, lng: -0.38 },
  ]);
  assert.deepEqual(
    fc.features.map((f) => f.properties.n),
    ["1", "2"],
  );
  assert.deepEqual(fc.features[0].geometry.coordinates, [-0.37, 39.47]);
});

test("routeLineFeatureCollection: vacía con 0 y 1 puntos", () => {
  assert.equal(routeLineFeatureCollection([]).features.length, 0);
  assert.equal(routeLineFeatureCollection([{ lat: 1, lng: 2 }]).features.length, 0);
  const fc = routeLineFeatureCollection([
    { lat: 39.47, lng: -0.37 },
    { lat: 39.48, lng: -0.38 },
  ]);
  assert.deepEqual(fc.features[0].geometry.coordinates, [
    [-0.37, 39.47],
    [-0.38, 39.48],
  ]);
});

test("pointFeatureCollection: 0 o 1 punto", () => {
  assert.equal(pointFeatureCollection(null).features.length, 0);
  assert.deepEqual(pointFeatureCollection({ lat: 39.47, lng: -0.37 }).features[0].geometry.coordinates, [
    -0.37, 39.47,
  ]);
});

test("boundsOf", () => {
  assert.equal(boundsOf([]), null);
  assert.deepEqual(
    boundsOf([
      { lat: 39.47, lng: -0.37 },
      { lat: 39.5, lng: -0.4 },
      { lat: 39.45, lng: -0.3 },
    ]),
    [-0.4, 39.45, -0.3, 39.5],
  );
});

test("markerPaint: color de capa sólo en pending y external", () => {
  assert.equal(markerPaint("external", { color: "#000000" }).color, "#000000");
  assert.equal(markerPaint("pending", { color: "#000000" }).color, "#000000");
  assert.notEqual(markerPaint("visited", { color: "#000000" }).color, "#000000");
});

test("splitClusterMarkers: sólo los external normales se agrupan", () => {
  const m = (id: string, state: "external" | "pending" | "selected", prominent?: boolean) => ({
    id,
    lat: 0,
    lng: 0,
    label: id,
    state,
    prominent,
  });
  const { clustered, top } = splitClusterMarkers([
    m("a", "external"),
    m("b", "external", true),
    m("c", "pending"),
    m("d", "selected"),
    m("e", "external"),
  ]);
  assert.deepEqual(clustered.map((x) => x.id), ["a", "e"]);
  assert.deepEqual(top.map((x) => x.id), ["b", "c", "d"]);
});
