import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bboxContains,
  boundsOf,
  haversineMeters,
  walkMinutes,
} from "./geo.ts";

const within = (d: number, ref: number, tol: number) =>
  Math.abs(d - ref) / ref <= tol;

test("haversine: BNA a LAX coincide con la referencia", () => {
  const d = haversineMeters(
    { lat: 36.12, lng: -86.67 },
    { lat: 33.94, lng: -118.4 },
  );
  assert.ok(within(d, 2_887_260, 0.005), `d=${d}`);
});

test("haversine: grado de latitud y cuarto de meridiano", () => {
  const one = haversineMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 });
  assert.ok(within(one, 111_195, 0.005), `one=${one}`);
  const quarter = haversineMeters({ lat: 0, lng: 0 }, { lat: 90, lng: 0 });
  assert.ok(within(quarter, 10_007_557, 0.005), `quarter=${quarter}`);
});

test("haversine: mismo punto es 0 y es simétrica", () => {
  const a = { lat: 39.86, lng: -4.03 };
  const b = { lat: 39.47, lng: -0.376 };
  assert.equal(haversineMeters(a, a), 0);
  assert.equal(haversineMeters(a, b), haversineMeters(b, a));
});

test("walkMinutes: valores conocidos y validación", () => {
  assert.ok(Math.abs(walkMinutes(1000) - 1300 / 75) < 1e-9);
  assert.equal(walkMinutes(4500, 4.5, 1), 60);
  assert.equal(walkMinutes(0), 0);
  assert.throws(() => walkMinutes(100, 0), RangeError);
});

test("boundsOf y bboxContains", () => {
  assert.equal(boundsOf([]), null);
  const b = boundsOf([
    { lat: 1, lng: 5 },
    { lat: -2, lng: 3 },
    { lat: 4, lng: -1 },
  ]);
  assert.deepEqual(b, { south: -2, west: -1, north: 4, east: 5 });
  assert.ok(b);
  assert.equal(bboxContains(b, { lat: 0, lng: 0 }), true);
  assert.equal(bboxContains(b, { lat: 4, lng: 5 }), true);
  assert.equal(bboxContains(b, { lat: 5, lng: 0 }), false);
});
