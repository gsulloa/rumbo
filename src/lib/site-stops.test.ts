import { test } from "node:test";
import assert from "node:assert/strict";
import { trackGuideId } from "./guide-track.ts";
import {
  siteQueueTracks,
  splitSiteGuides,
  stopDuration,
  type SiteAudio,
  type SiteGuideLike,
} from "./site-stops.ts";

function g(
  id: string,
  stopPosition: number | null,
  opts: { language?: string; audios?: SiteAudio[]; words?: number; title?: string } = {},
): SiteGuideLike {
  return {
    id,
    language: opts.language ?? "es",
    title: opts.title ?? id,
    scriptLong: "palabra ".repeat(opts.words ?? 10),
    scriptShort: null,
    stopPosition,
    audios: opts.audios ?? [],
  };
}
const long = (url: string, durationSeconds = 100): SiteAudio => ({ variant: "long", url, durationSeconds });
const short = (url: string, durationSeconds = 40): SiteAudio => ({ variant: "short", url, durationSeconds });

test("separa la guía general y los puntos", () => {
  const { overview, stops } = splitSiteGuides([g("s1", 1), g("o", null), g("s2", 2)]);
  assert.equal(overview?.id, "o");
  assert.deepEqual(stops.map((s) => s.id), ["s1", "s2"]);
});

test("los puntos se ordenan por stopPosition aunque lleguen desordenados", () => {
  const { stops } = splitSiteGuides([g("c", 3), g("a", 1), g("b", 2)]);
  assert.deepEqual(stops.map((s) => s.id), ["a", "b", "c"]);
});

test("desempate por título", () => {
  const { stops } = splitSiteGuides([g("x", 1, { title: "Zeta" }), g("y", 1, { title: "Alfa" })]);
  assert.deepEqual(stops.map((s) => s.id), ["y", "x"]);
});

test("un punto en otro idioma no aparece si la guía general es es", () => {
  const { overview, stops } = splitSiteGuides([
    g("o", null),
    g("s-es", 1),
    g("s-en", 1, { language: "en" }),
  ]);
  assert.equal(overview?.language, "es");
  assert.deepEqual(stops.map((s) => s.id), ["s-es"]);
});

test("sin guía general, los puntos se devuelven igual", () => {
  const { overview, stops } = splitSiteGuides([g("s1", 1), g("s2", 2)]);
  assert.equal(overview, null);
  assert.equal(stops.length, 2);
});

test("la cola salta las guías sin audio y prefiere long", () => {
  const tracks = siteQueueTracks(
    "Lonja",
    g("o", null, { audios: [short("u-short"), long("u-long")] }),
    [g("s1", 1), g("s2", 2, { audios: [short("u2-short")] }), g("s3", 3, { audios: [long("u3")] })],
  );
  assert.deepEqual(
    tracks.map((t) => [t.id, t.url]),
    [
      ["o:long", "u-long"],
      ["s2:short", "u2-short"],
      ["s3:long", "u3"],
    ],
  );
});

test("la duración estimada sale de las palabras", () => {
  const d = stopDuration(g("s", 1, { words: 290 }));
  assert.deepEqual(d, { seconds: 100, estimated: true });
  assert.deepEqual(stopDuration(g("s", 1, { words: 10 })), { seconds: 60, estimated: true });
});

test("la duración con audio usa el audio", () => {
  assert.deepEqual(stopDuration(g("s", 1, { audios: [short("a", 30), long("b", 90)] })), {
    seconds: 90,
    estimated: false,
  });
});

test("trackGuideId", () => {
  assert.equal(trackGuideId("abc:long"), "abc");
  assert.equal(trackGuideId("sin-variante"), "sin-variante");
});
