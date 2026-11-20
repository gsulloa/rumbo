import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeRequestCursor,
  encodeRequestCursor,
  hasCurrentLongAudio,
  mapRequestOptions,
  openRequestFor,
  type OpenRequest,
  type PlaceRequestState,
} from "./content-requests.ts";

const ID = "3f2b8c1e-5d4a-4b6f-9a7e-1c2d3e4f5a6b";

test("cursor: encode y decode son inversos", () => {
  const createdAt = "2026-11-20T10:15:30.123456Z";
  const decoded = decodeRequestCursor(encodeRequestCursor(createdAt, ID));
  assert.equal(decoded?.id, ID);
  assert.equal(decoded?.createdAt, createdAt);
});

test("cursor: valores inválidos dan null", () => {
  const bad: unknown[] = [
    undefined,
    "",
    "x_y",
    ["a"],
    "2026-11-20T10:15:30Z_nope",
    `2026-11-20T10:15:30.123Z_${ID}`,
    `_${ID}`,
    "basura",
  ];
  for (const raw of bad) {
    assert.equal(decodeRequestCursor(raw), null, String(raw));
  }
});

test("openRequestFor", () => {
  const open: OpenRequest[] = [
    { id: "1", kind: "audio", guideId: "g1", status: "pending", mine: true },
    { id: "2", kind: "guide", guideId: null, status: "in_progress", mine: true },
  ];
  assert.equal(openRequestFor(open, "audio", "g1")?.id, "1");
  assert.equal(openRequestFor(open, "audio", "g2"), null);
  assert.equal(openRequestFor(open, "guide", "g9")?.id, "2");
  assert.equal(openRequestFor(open, "stops"), null);
});

test("hasCurrentLongAudio", () => {
  const long = (v?: number) => ({ variant: "long", contentVersion: v });
  assert.equal(hasCurrentLongAudio({ contentVersion: 2, audios: [long(2)] }), true);
  assert.equal(hasCurrentLongAudio({ contentVersion: 2, audios: [long(1)] }), false);
  assert.equal(
    hasCurrentLongAudio({ contentVersion: 2, audios: [{ variant: "short", contentVersion: 2 }] }),
    false,
  );
  assert.equal(hasCurrentLongAudio({ contentVersion: 1, audios: [{ variant: "long" }] }), false);
  assert.equal(hasCurrentLongAudio({ contentVersion: 1, audios: [] }), false);
});

const state = (over: Partial<PlaceRequestState> = {}): PlaceRequestState => ({
  placeId: "p1",
  guideId: null,
  needsAudio: false,
  hasStops: false,
  openRequests: [],
  ...over,
});

test("mapRequestOptions: sin guía ni puntos", () => {
  const o = mapRequestOptions(state());
  assert.equal(o.length, 1);
  assert.equal(o[0].kind, "guide");
  assert.equal(o[0].label, "Solicitar guía");
});

test("mapRequestOptions: sin guía y con puntos", () => {
  assert.deepEqual(mapRequestOptions(state({ hasStops: true })), []);
});

test("mapRequestOptions: con guía, audio pendiente y sin puntos", () => {
  const o = mapRequestOptions(state({ guideId: "g1", needsAudio: true }));
  assert.deepEqual(
    o.map((x) => x.kind),
    ["audio", "guide", "stops"],
  );
});

test("mapRequestOptions: con guía al día y con puntos", () => {
  const o = mapRequestOptions(state({ guideId: "g1", hasStops: true }));
  assert.deepEqual(
    o.map((x) => x.kind),
    ["guide"],
  );
});

test("mapRequestOptions: solicitud abierta", () => {
  const open: OpenRequest[] = [
    { id: "1", kind: "guide", guideId: null, status: "in_progress", mine: true },
    { id: "2", kind: "audio", guideId: "otra", status: "pending", mine: true },
  ];
  const o = mapRequestOptions(state({ guideId: "g1", needsAudio: true, openRequests: open }));
  assert.equal(o.find((x) => x.kind === "guide")?.open?.status, "in_progress");
  assert.equal(o.find((x) => x.kind === "audio")?.open, null);
});
