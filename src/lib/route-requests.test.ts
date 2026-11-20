import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bboxAround,
  formatRouteBrief,
  parseRouteBrief,
  pointInBbox,
  routeGeometryProblems,
  routeSearchBbox,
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

const ALICANTE = {
  castillo: { slug: "castillo", lat: 38.3489, lng: -0.4779 },
  santaMaria: { slug: "santa-maria", lat: 38.3457, lng: -0.4797 },
  sanNicolas: { slug: "san-nicolas", lat: 38.3451, lng: -0.4836 },
  explanada: { slug: "explanada", lat: 38.3418, lng: -0.4834 },
};
const alicanteBrief = (mode: "walk" | "car" = "walk") =>
  routeBriefSchema.parse({
    area: {
      name: "Alicante",
      center: { lat: 38.345, lng: -0.481 },
      bbox: [-0.52, 38.32, -0.44, 38.37],
    },
    durationMinutes: 240,
    mode,
    theme: null,
  });

function sideKm(b: [number, number, number, number]) {
  const [w, s, e, n] = b;
  return {
    lat: (n - s) * 111.32,
    lng: (e - w) * 111.32 * Math.cos((((s + n) / 2) * Math.PI) / 180),
  };
}

test("routeSearchBbox: zona pequeña se expande al mínimo", () => {
  const b = routeBriefSchema.parse({
    ...valid,
    area: { name: "X", center: { lat: 40, lng: 0 }, bbox: [-0.006, 39.995, 0.006, 40.005] },
  });
  const { lat, lng } = sideKm(routeSearchBbox(b));
  assert.ok(Math.abs(lat - 4) / 4 < 0.05);
  assert.ok(Math.abs(lng - 4) / 4 < 0.05);
});

test("routeSearchBbox: zona enorme se recorta al máximo", () => {
  const area = { name: "España", center: { lat: 40, lng: -3 }, bbox: [-9.5, 36, 3.3, 43.8] };
  const walk = sideKm(routeSearchBbox(routeBriefSchema.parse({ ...valid, mode: "walk", area })));
  assert.ok(Math.abs(walk.lat - 25) / 25 < 0.05);
  assert.ok(Math.abs(walk.lng - 25) / 25 < 0.05);
  const car = sideKm(routeSearchBbox(routeBriefSchema.parse({ ...valid, mode: "car", area })));
  assert.ok(Math.abs(car.lat - 200) / 200 < 0.05);
});

test("pointInBbox: dentro, fuera y dentro del margen", () => {
  const bbox: [number, number, number, number] = [-0.52, 38.32, -0.44, 38.37];
  assert.equal(pointInBbox(bbox, { lat: 38.34, lng: -0.48 }), true);
  assert.equal(pointInBbox(bbox, { lat: 38.371, lng: -0.48 }), false);
  assert.equal(pointInBbox(bbox, { lat: 38.371, lng: -0.48 }, 0.5), true);
  assert.equal(pointInBbox(bbox, { lat: 38.4, lng: -0.48 }, 0.5), false);
});

test("routeGeometryProblems: casco antiguo de Alicante a pie es válido", () => {
  const stops = [ALICANTE.castillo, ALICANTE.santaMaria, ALICANTE.sanNicolas, ALICANTE.explanada];
  assert.deepEqual(routeGeometryProblems(stops, alicanteBrief()), []);
});

test("routeGeometryProblems: parada en Valencia queda fuera y el tramo es largo", () => {
  const valencia = { slug: "valencia", lat: 39.47, lng: -0.37 };
  const p = routeGeometryProblems(
    [ALICANTE.castillo, ALICANTE.santaMaria, valencia, ALICANTE.explanada],
    alicanteBrief(),
  );
  assert.ok(p.some((m) => m.includes("'valencia' está fuera de la zona")));
  assert.ok(p.some((m) => m.includes("tramo")));
});

test("routeGeometryProblems: tramo de 5 km a pie no, en coche sí", () => {
  const far = { slug: "lejos", lat: 38.3489 + 5 / 111.32, lng: -0.4779 };
  const stops = [ALICANTE.castillo, far];
  const walk = routeGeometryProblems(stops, alicanteBrief("walk"));
  assert.ok(walk.some((m) => m.includes("tramo") && m.includes("a pie")));
  assert.deepEqual(routeGeometryProblems(stops, alicanteBrief("car")), []);
});
