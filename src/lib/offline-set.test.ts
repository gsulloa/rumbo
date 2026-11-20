import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildTripAudioManifest,
  formatMegabytes,
  parseOfflineRegistry,
  summarizeTripAudio,
  urlsToRemove,
  withTrip,
  withoutTrip,
  type GuideAudioRow,
  type TripAudioEntry,
} from "./offline-set.ts";

function row(
  placeId: string,
  language: string,
  variant: "long" | "short",
  bytes = 100,
  url?: string,
  stopPosition: number | null = null,
): GuideAudioRow {
  const suffix = stopPosition === null ? "" : `-s${stopPosition}`;
  return {
    placeId,
    guideId: `g-${placeId}-${language}${stopPosition === null ? "" : `-s${stopPosition}`}`,
    language,
    stopPosition,
    variant,
    url: url ?? `https://x.public.blob.vercel-storage.com/${placeId}-${language}-${variant}${suffix}.mp3`,
    bytes,
  };
}

test("#53: guía general y puntos entran en orden", () => {
  const m = buildTripAudioManifest(
    ["a"],
    [
      row("a", "es", "long", 1, undefined, 2),
      row("a", "es", "long", 1, undefined, 1),
      row("a", "es", "short", 1),
      row("a", "es", "long", 1),
    ],
  );
  assert.equal(m.entries.length, 4);
  assert.deepEqual(
    m.entries.map((e) => e.guideId),
    ["g-a-es", "g-a-es", "g-a-es-s1", "g-a-es-s2"],
  );
  assert.deepEqual(m.entries.slice(0, 2).map((e) => e.variant), ["long", "short"]);
});

test("#53: un lugar solo con puntos los incluye", () => {
  const m = buildTripAudioManifest(["a"], [row("a", "es", "long", 1, undefined, 1)]);
  assert.equal(m.entries.length, 1);
});

test("#53: un punto en en no entra si la guía general es es", () => {
  const m = buildTripAudioManifest(
    ["a"],
    [row("a", "es", "long"), row("a", "es", "long", 1, undefined, 1), row("a", "en", "long", 1, undefined, 1)],
  );
  assert.deepEqual(m.entries.map((e) => e.guideId), ["g-a-es", "g-a-es-s1"]);
});

test("manifest prefers es over en", () => {
  const m = buildTripAudioManifest(["a"], [row("a", "en", "long"), row("a", "es", "long")]);
  assert.equal(m.entries.length, 1);
  assert.match(m.entries[0].url, /-es-/);
});

test("manifest falls back to first language", () => {
  const m = buildTripAudioManifest(["a"], [row("a", "fr", "long"), row("a", "en", "long")]);
  assert.match(m.entries[0].url, /-en-/);
});

test("manifest puts long before short and skips places without rows", () => {
  const m = buildTripAudioManifest(
    ["a", "b"],
    [row("a", "es", "short", 10), row("a", "es", "long", 20)],
  );
  assert.deepEqual(m.entries.map((e) => e.variant), ["long", "short"]);
  assert.equal(m.totalBytes, 30);
});

test("manifest dedupes repeated places and urls and follows stop order", () => {
  const shared = "https://x.public.blob.vercel-storage.com/shared.mp3";
  const m = buildTripAudioManifest(
    ["b", "a", "b"],
    [row("a", "es", "long", 5, shared), row("b", "es", "long", 7, shared), row("b", "es", "short", 3)],
  );
  assert.equal(m.entries.length, 2);
  assert.equal(m.entries[0].placeId, "b");
  assert.equal(m.totalBytes, 10);
});

test("manifest Toledo-like: 5 places with long = 5 entries", () => {
  const ids = ["1", "2", "3", "4", "5"];
  const m = buildTripAudioManifest(ids, ids.map((i) => row(i, "es", "long")));
  assert.equal(m.entries.length, 5);
});

test("summarizeTripAudio", () => {
  const e = (u: string, bytes: number): TripAudioEntry => ({
    url: u,
    bytes,
    guideId: "g",
    variant: "long",
    placeId: "p",
  });
  assert.equal(summarizeTripAudio([], new Set()).status, "empty");
  const entries = [e("u1", 10), e("u2", 20)];
  assert.equal(summarizeTripAudio(entries, new Set()).status, "none");
  const partial = summarizeTripAudio(entries, new Set(["u1"]));
  assert.equal(partial.status, "partial");
  assert.equal(partial.missingBytes, 20);
  assert.equal(partial.cachedCount, 1);
  assert.equal(summarizeTripAudio(entries, new Set(["u1", "u2"])).status, "complete");
});

test("urlsToRemove keeps urls shared with other trips", () => {
  const reg = { A: ["https://a/u1", "https://a/u2"], B: ["https://a/u2", "https://a/u3"] };
  assert.deepEqual(urlsToRemove(reg, "A", ["https://a/u1", "https://a/u2"]), ["https://a/u1"]);
  assert.deepEqual(
    urlsToRemove(reg, "A", ["https://a/u1", "https://a/u2", "https://a/u4"]),
    ["https://a/u1", "https://a/u4"],
  );
  assert.deepEqual(urlsToRemove(reg, "C", ["https://a/u2", "https://a/u9"]), ["https://a/u9"]);
});

test("parseOfflineRegistry", () => {
  assert.deepEqual(parseOfflineRegistry(null), {});
  assert.deepEqual(parseOfflineRegistry("x"), {});
  assert.deepEqual(parseOfflineRegistry({ a: 1 }), {});
  const ok = { a: ["https://a.test/x.mp3"] };
  assert.deepEqual(parseOfflineRegistry(ok), ok);
});

test("withTrip / withoutTrip do not mutate", () => {
  const reg = { A: ["https://a/u1"] };
  const next = withTrip(reg, "B", ["https://a/u2", "https://a/u2"]);
  assert.deepEqual(reg, { A: ["https://a/u1"] });
  assert.deepEqual(next.B, ["https://a/u2"]);
  const without = withoutTrip(next, "A");
  assert.deepEqual(Object.keys(next), ["A", "B"]);
  assert.deepEqual(Object.keys(without), ["B"]);
});

test("formatMegabytes", () => {
  assert.equal(formatMegabytes(0), "0 MB");
  assert.equal(formatMegabytes(50_000), "0,1 MB");
  assert.equal(formatMegabytes(12_345_678), "12,3 MB");
  assert.equal(formatMegabytes(1_000_000), "1,0 MB");
});
