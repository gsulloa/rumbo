import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { audioJobsFor, estimateSeconds } from "./audio-needs.ts";
import type { GuideAudioRow } from "./types.ts";

function row(overrides: Partial<GuideAudioRow> = {}): GuideAudioRow {
  return {
    guideId: "g1",
    guideSlug: "lugar-a-es",
    placeSlug: "lugar-a",
    placeName: "Lugar A",
    title: "Lugar A",
    stopPosition: null,
    contentVersion: 2,
    contentHash: "h",
    scriptLong: "palabra ".repeat(300),
    scriptShort: "corto ".repeat(100),
    audios: [],
    ...overrides,
  };
}

const audio = (variant: "long" | "short", contentVersion: number) => ({
  variant,
  contentVersion,
  sha256: "a".repeat(64),
  url: "https://x/a.mp3",
});

describe("audioJobsFor", () => {
  it("sin audios pide long y short", () => {
    const jobs = audioJobsFor(row(), { force: false });
    assert.deepEqual(jobs.map((j) => j.variant), ["long", "short"]);
    assert.equal(jobs[0].words, 300);
    assert.equal(jobs[0].existing, null);
  });

  it("un punto interno solo pide long aunque tenga scriptShort", () => {
    const jobs = audioJobsFor(row({ stopPosition: 1 }), { force: false });
    assert.deepEqual(jobs.map((j) => j.variant), ["long"]);
  });

  it("long al día y short viejo: solo short", () => {
    const jobs = audioJobsFor(row({ audios: [audio("long", 2), audio("short", 1)] }), {
      force: false,
    });
    assert.deepEqual(jobs.map((j) => j.variant), ["short"]);
    assert.equal(jobs[0].existing?.url, "https://x/a.mp3");
  });

  it("todo al día: sin trabajos", () => {
    assert.equal(
      audioJobsFor(row({ audios: [audio("long", 3), audio("short", 2)] }), { force: false }).length,
      0,
    );
  });

  it("force pide todas las variantes", () => {
    const jobs = audioJobsFor(row({ audios: [audio("long", 2), audio("short", 2)] }), {
      force: true,
    });
    assert.deepEqual(jobs.map((j) => j.variant), ["long", "short"]);
  });

  it("scriptShort vacío o nulo: solo long", () => {
    assert.equal(audioJobsFor(row({ scriptShort: "  " }), { force: false }).length, 1);
    assert.equal(audioJobsFor(row({ scriptShort: null }), { force: false }).length, 1);
  });
});

describe("estimateSeconds", () => {
  it("usa 2,9 palabras por segundo", () => {
    assert.equal(estimateSeconds(290), 100);
  });
});
