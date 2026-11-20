import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeRequestCursor,
  encodeRequestCursor,
  hasCurrentLongAudio,
  openRequestFor,
  type OpenRequest,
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
    { id: "1", kind: "audio", guideId: "g1", status: "pending" },
    { id: "2", kind: "guide", guideId: null, status: "in_progress" },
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
