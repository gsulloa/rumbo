import { test } from "node:test";
import assert from "node:assert/strict";
import { clusterRadiusPx, pickNearestHit, type HitCandidate } from "./map-hit.ts";

const at = (x: number, radius: number, item: string): HitCandidate<string> => ({
  x,
  y: 0,
  radius,
  item,
});
const P = { x: 0, y: 0 };

test("alcance de un marcador de radio 7", () => {
  assert.equal(pickNearestHit(P, [at(20, 7, "a")]), "a");
  assert.equal(pickNearestHit(P, [at(24, 7, "a")]), null);
});

test("alcance mínimo de 22 px", () => {
  assert.equal(pickNearestHit(P, [at(21, 6, "a")]), "a");
  assert.equal(pickNearestHit(P, [at(23, 6, "a")]), null);
});

test("gana el más cercano", () => {
  assert.equal(pickNearestHit(P, [at(15, 7, "lejos"), at(10, 7, "cerca")]), "cerca");
});

test("un toque dentro del cluster gana a un marcador cercano", () => {
  assert.equal(pickNearestHit(P, [at(12, 7, "marcador"), at(10, 22, "cluster")]), "cluster");
});

test("empate exacto: el primero", () => {
  assert.equal(pickNearestHit(P, [at(10, 7, "a"), at(-10, 7, "b")]), "a");
});

test("lista vacía", () => {
  assert.equal(pickNearestHit(P, []), null);
});

test("clusterRadiusPx", () => {
  assert.equal(clusterRadiusPx(1), 14);
  assert.equal(clusterRadiusPx(10), 18);
  assert.equal(clusterRadiusPx(49), 18);
  assert.equal(clusterRadiusPx(50), 22);
});
