import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bboxAround,
  formatRouteBrief,
  parseRouteBrief,
  routeBriefSchema,
} from "./route-requests.ts";

const valid = {
  area: {
    name: "Valencia",
    center: { lat: 39.47, lng: -0.37 },
    bbox: [-0.42, 39.44, -0.33, 39.5],
  },
  durationMinutes: 240,
  mode: "walk",
  theme: "Modernismo",
};

test("brief válido parsea y la temática en blanco queda null", () => {
  assert.equal(routeBriefSchema.safeParse(valid).success, true);
  const r = routeBriefSchema.parse({ ...valid, theme: "  " });
  assert.equal(r.theme, null);
});

test("brief rechaza modo, duración, bbox, claves extra y lat inválidos", () => {
  assert.equal(routeBriefSchema.safeParse({ ...valid, mode: "bike" }).success, false);
  assert.equal(routeBriefSchema.safeParse({ ...valid, durationMinutes: 60 }).success, false);
  const badBbox = { ...valid, area: { ...valid.area, bbox: [0.5, 39.44, -0.33, 39.5] } };
  assert.equal(routeBriefSchema.safeParse(badBbox).success, false);
  assert.equal(routeBriefSchema.safeParse({ ...valid, extra: 1 }).success, false);
  const badLat = { ...valid, area: { ...valid.area, center: { lat: 91, lng: 0 } } };
  assert.equal(routeBriefSchema.safeParse(badLat).success, false);
});

test("bboxAround: ancho en latitud, centro y orden", () => {
  const c = { lat: 38.345, lng: -0.481 };
  const [w, s, e, n] = bboxAround(c, 3);
  assert.ok(w < e && s < n);
  assert.ok(Math.abs(n - s - 0.0539) < 1e-3);
  assert.ok(Math.abs((w + e) / 2 - c.lng) < 1e-9);
  assert.ok(Math.abs((s + n) / 2 - c.lat) < 1e-9);
});

test("formatRouteBrief omite lo que falta", () => {
  const b = routeBriefSchema.parse({ ...valid, durationMinutes: null, theme: "" });
  assert.equal(formatRouteBrief(b), "A pie");
  assert.equal(formatRouteBrief(routeBriefSchema.parse(valid)), "Medio día · A pie · Modernismo");
});

test("parseRouteBrief devuelve null si es inválido", () => {
  assert.equal(parseRouteBrief({}), null);
  assert.notEqual(parseRouteBrief(valid), null);
});
