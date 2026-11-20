import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { parseRange } from "./range.ts";
import { OFFLINE_AUDIO_CACHE } from "./offline-set.ts";

type Sw = {
  parseRange: (h: string | null, s: number) => unknown;
  rangeResponseFromBlob: (b: Blob, type: string, range: string | null) => Response;
  cachesToDelete: (names: string[]) => string[];
  AUDIO_CACHE: string;
  isPurging: () => boolean;
  forgetAudio: (urls: string[] | null) => void;
};

const src = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
const ctx = vm.createContext({
  self: { addEventListener() {}, location: { origin: "https://rumbo.test" } },
  Response,
  Headers,
  Blob,
  URL,
  Request,
});
vm.runInContext(src, ctx);
const sw = vm.runInContext(
  "({ parseRange, rangeResponseFromBlob, cachesToDelete, AUDIO_CACHE, isPurging, forgetAudio })",
  ctx,
) as Sw;

const cases: [string | null, number][] = [
  [null, 1000],
  ["", 1000],
  ["items=0-1", 1000],
  ["bytes=0-1", 1000],
  ["bytes=0-", 1000],
  ["bytes=500-", 1000],
  ["bytes=0-5000", 1000],
  ["bytes=-200", 1000],
  ["bytes=-5000", 1000],
  ["bytes=1000-", 1000],
  ["bytes=1000-1001", 1000],
  ["bytes=-0", 1000],
  ["bytes=5-2", 1000],
  ["bytes=0-1,5-6", 1000],
  ["bytes=abc", 1000],
  ["bytes=-", 1000],
  ["Bytes=0-1", 1000],
  ["bytes=0-", 0],
];

test("sw parseRange matches src/lib/range.ts", () => {
  for (const [h, s] of cases) {
    assert.equal(JSON.stringify(sw.parseRange(h, s)), JSON.stringify(parseRange(h, s)), `${h} / ${s}`);
  }
});

test("sw AUDIO_CACHE matches OFFLINE_AUDIO_CACHE", () => {
  assert.equal(sw.AUDIO_CACHE, OFFLINE_AUDIO_CACHE);
});

test("rangeResponseFromBlob builds 200/206/416", async () => {
  const blob = new Blob([new Uint8Array(1000)]);
  const partial = sw.rangeResponseFromBlob(blob, "audio/mpeg", "bytes=0-1");
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get("content-range"), "bytes 0-1/1000");
  assert.equal(partial.headers.get("content-length"), "2");
  assert.equal(partial.headers.get("accept-ranges"), "bytes");
  assert.equal((await partial.arrayBuffer()).byteLength, 2);

  const full = sw.rangeResponseFromBlob(blob, "audio/mpeg", null);
  assert.equal(full.status, 200);
  assert.equal((await full.arrayBuffer()).byteLength, 1000);

  const bad = sw.rangeResponseFromBlob(blob, "audio/mpeg", "bytes=2000-");
  assert.equal(bad.status, 416);
  assert.equal(bad.headers.get("content-range"), "bytes */1000");
});

test("cachesToDelete never removes audio or foreign caches", () => {
  assert.deepEqual(
    sw.cachesToDelete(["rumbo-shell-v0", "rumbo-audio-v1", "rumbo-pages-v1", "otra"]),
    ["rumbo-shell-v0"],
  );
});

test("isPurging is false by default and true after a purge", () => {
  assert.equal(sw.isPurging(), false);
  assert.equal(vm.runInContext("purgeUntil = Date.now() + PURGE_BLOCK_MS; isPurging()", ctx), true);
  vm.runInContext("purgeUntil = 0", ctx);
  assert.equal(sw.isPurging(), false);
});

test("forgetAudio clears the memo only for matching urls", () => {
  const set = 'lastAudio = { url: "u", blob: new Blob([]), type: "audio/mpeg" }';
  vm.runInContext(set, ctx);
  sw.forgetAudio(["x"]);
  assert.notEqual(vm.runInContext("lastAudio", ctx), null);
  sw.forgetAudio(["u"]);
  assert.equal(vm.runInContext("lastAudio", ctx), null);
  vm.runInContext(set, ctx);
  sw.forgetAudio(null);
  assert.equal(vm.runInContext("lastAudio", ctx), null);
});
