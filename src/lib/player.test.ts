import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clamp,
  clampTime,
  formatPlaybackRate,
  formatTime,
  initialPlayerState,
  makeTrackId,
  mediaErrorMessage,
  nextPlaybackRate,
  parseStoredPosition,
  playerReducer,
  resumeFrom,
  shouldSavePosition,
  toPositionState,
  type PlayerState,
  type Track,
} from "./player.ts";

const track: Track = {
  id: "t:long",
  title: "T",
  subtitle: "S",
  url: "/a.mp3",
  durationSeconds: 90,
  transcript: "x",
};

test("formatTime", () => {
  assert.equal(formatTime(0), "0:00");
  assert.equal(formatTime(59.9), "0:59");
  assert.equal(formatTime(75.9), "1:15");
  assert.equal(formatTime(3600), "1:00:00");
  assert.equal(formatTime(3725), "1:02:05");
  assert.equal(formatTime(NaN), "0:00");
  assert.equal(formatTime(-5), "0:00");
  assert.equal(formatTime(Infinity), "0:00");
});

test("clamp y clampTime", () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-1, 0, 10), 0);
  assert.equal(clamp(11, 0, 10), 10);
  assert.equal(clamp(NaN, 2, 10), 2);
  assert.equal(clampTime(50, 90), 50);
  assert.equal(clampTime(-3, 90), 0);
  assert.equal(clampTime(100, 90), 90);
  assert.equal(clampTime(NaN, 90), 0);
  assert.equal(clampTime(500, 0), 500);
});

test("playerReducer: load", () => {
  const a = playerReducer(initialPlayerState, { type: "load", track, autoplay: true });
  assert.equal(a.status, "loading");
  assert.equal(a.duration, 90);
  const b = playerReducer(initialPlayerState, { type: "load", track, autoplay: false });
  assert.equal(b.status, "paused");
  const fast: PlayerState = { ...initialPlayerState, rate: 1.5 };
  assert.equal(playerReducer(fast, { type: "load", track, autoplay: false }).rate, 1.5);
});

test("playerReducer: acciones sin pista devuelven el mismo estado", () => {
  const actions = [
    { type: "durationchange", duration: 10 },
    { type: "timeupdate", currentTime: 3 },
    { type: "playing" },
    { type: "pause" },
    { type: "waiting" },
    { type: "ended" },
    { type: "error", message: "x" },
  ] as const;
  for (const action of actions) {
    assert.equal(playerReducer(initialPlayerState, action), initialPlayerState);
  }
});

test("playerReducer: duration, timeupdate, pause, ended", () => {
  const loaded = playerReducer(initialPlayerState, { type: "load", track, autoplay: false });
  assert.equal(playerReducer(loaded, { type: "durationchange", duration: NaN }), loaded);
  assert.equal(playerReducer(loaded, { type: "durationchange", duration: Infinity }), loaded);
  assert.equal(playerReducer(loaded, { type: "durationchange", duration: 100 }).duration, 100);
  assert.equal(playerReducer(loaded, { type: "timeupdate", currentTime: 500 }).currentTime, 90);
  const errored = playerReducer(loaded, { type: "error", message: "boom" });
  assert.equal(playerReducer(errored, { type: "pause" }).status, "error");
  assert.equal(playerReducer(loaded, { type: "ended" }).currentTime, 90);
});

test("playerReducer: reset y ratechange", () => {
  const loaded = playerReducer(
    { ...initialPlayerState, rate: 1.25 },
    { type: "load", track, autoplay: false },
  );
  const reset = playerReducer(loaded, { type: "reset" });
  assert.equal(reset.track, null);
  assert.equal(reset.rate, 1.25);
  assert.equal(playerReducer(initialPlayerState, { type: "ratechange", rate: 1.3 }).rate, 1.25);
});

test("nextPlaybackRate y formatPlaybackRate", () => {
  assert.equal(nextPlaybackRate(1), 1.25);
  assert.equal(nextPlaybackRate(1.25), 1.5);
  assert.equal(nextPlaybackRate(1.5), 1);
  assert.equal(formatPlaybackRate(1), "1×");
  assert.equal(formatPlaybackRate(1.25), "1,25×");
  assert.equal(formatPlaybackRate(1.5), "1,5×");
});

test("parseStoredPosition", () => {
  assert.equal(parseStoredPosition(null), null);
  assert.equal(parseStoredPosition(""), null);
  assert.equal(parseStoredPosition("abc"), null);
  assert.equal(parseStoredPosition("-1"), null);
  assert.equal(parseStoredPosition("Infinity"), null);
  assert.equal(parseStoredPosition("42.5"), 42.5);
});

test("resumeFrom", () => {
  assert.equal(resumeFrom(null, 90), 0);
  assert.equal(resumeFrom(30, 90), 30);
  assert.equal(resumeFrom(87, 90), 0);
  assert.equal(resumeFrom(120, 0), 120);
});

test("shouldSavePosition", () => {
  assert.equal(shouldSavePosition(0, 4.9), false);
  assert.equal(shouldSavePosition(0, 5), true);
  assert.equal(shouldSavePosition(20, 10), true);
});

test("toPositionState", () => {
  assert.equal(toPositionState({ duration: NaN, currentTime: 1, rate: 1 }), null);
  assert.equal(toPositionState({ duration: 90, currentTime: 1, rate: 0 }), null);
  assert.deepEqual(toPositionState({ duration: 90, currentTime: 100, rate: 1.5 }), {
    duration: 90,
    position: 90,
    playbackRate: 1.5,
  });
});

test("mediaErrorMessage y makeTrackId", () => {
  assert.equal(mediaErrorMessage(2), "Error de red al cargar el audio.");
  assert.equal(mediaErrorMessage(undefined), "No se pudo reproducir el audio.");
  assert.equal(makeTrackId("abc", "short"), "abc:short");
});
