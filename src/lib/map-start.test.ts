import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAP_FALLBACK_VIEW,
  shouldGateLayers,
  startLocateAction,
  userStartView,
} from "./map-start.ts";

test("startLocateAction según permiso", () => {
  assert.equal(startLocateAction("denied"), "skip");
  assert.equal(startLocateAction("unsupported"), "skip");
  assert.equal(startLocateAction("granted"), "locate");
  assert.equal(startLocateAction("prompt"), "locate");
});

test("shouldGateLayers", () => {
  const base = { expired: false, failed: false, hasPosition: false };
  assert.equal(shouldGateLayers({ ...base, permission: null }), true);
  assert.equal(shouldGateLayers({ ...base, permission: "granted" }), true);
  assert.equal(shouldGateLayers({ ...base, permission: "granted", expired: true }), false);
  assert.equal(shouldGateLayers({ ...base, permission: "granted", failed: true }), false);
  assert.equal(shouldGateLayers({ ...base, permission: "granted", hasPosition: true }), false);
  assert.equal(shouldGateLayers({ ...base, permission: "prompt" }), false);
  assert.equal(shouldGateLayers({ ...base, permission: "denied" }), false);
  assert.equal(shouldGateLayers({ ...base, permission: "unsupported" }), false);
});

test("userStartView valida la posición", () => {
  const v = userStartView({ lat: 40.4168, lng: -3.7038 });
  assert.deepEqual(v?.center, { lat: 40.4168, lng: -3.7038 });
  assert.equal(v?.zoom, 15);
  assert.equal(userStartView({ lat: NaN, lng: 0 }), null);
  assert.equal(userStartView({ lat: 91, lng: 0 }), null);
  assert.equal(userStartView({ lat: 0, lng: 181 }), null);
});

test("MAP_FALLBACK_VIEW es Valencia", () => {
  assert.deepEqual(MAP_FALLBACK_VIEW.center, { lat: 39.4699, lng: -0.3763 });
});
