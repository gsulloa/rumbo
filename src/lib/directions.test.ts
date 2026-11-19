import { test } from "node:test";
import assert from "node:assert/strict";
import {
  appleMapsDirectionsUrl,
  googleMapsDirectionsUrl,
  isAppleMobile,
  preferredDirectionsUrl,
} from "./directions.ts";

const dest = { lat: 39.4753, lng: -0.3753 };
const origin = { lat: 39.47, lng: -0.37 };
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
const MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

test("Google sin origin", () => {
  const u = new URL(googleMapsDirectionsUrl(dest));
  assert.equal(u.host, "www.google.com");
  assert.equal(u.searchParams.get("api"), "1");
  assert.equal(u.searchParams.get("destination"), "39.475300,-0.375300");
  assert.equal(u.searchParams.get("travelmode"), "walking");
  assert.equal(u.searchParams.has("origin"), false);
});

test("Google con origin", () => {
  const u = new URL(googleMapsDirectionsUrl(dest, { origin }));
  assert.equal(u.searchParams.get("origin"), "39.470000,-0.370000");
});

test("Apple con dirflg y saddr", () => {
  const u = new URL(appleMapsDirectionsUrl(dest, { origin }));
  assert.equal(u.host, "maps.apple.com");
  assert.equal(u.searchParams.get("daddr"), "39.475300,-0.375300");
  assert.equal(u.searchParams.get("dirflg"), "w");
  assert.equal(u.searchParams.get("saddr"), "39.470000,-0.370000");
});

test("transit", () => {
  assert.equal(
    new URL(googleMapsDirectionsUrl(dest, { mode: "transit" })).searchParams.get("travelmode"),
    "transit",
  );
  assert.equal(
    new URL(appleMapsDirectionsUrl(dest, { mode: "transit" })).searchParams.get("dirflg"),
    "r",
  );
});

test("preferredDirectionsUrl según user agent", () => {
  assert.equal(new URL(preferredDirectionsUrl(IPHONE, dest)).host, "maps.apple.com");
  assert.equal(new URL(preferredDirectionsUrl(ANDROID, dest)).host, "www.google.com");
  assert.equal(new URL(preferredDirectionsUrl(MAC, dest)).host, "www.google.com");
  assert.equal(isAppleMobile(IPHONE), true);
  assert.equal(isAppleMobile(MAC), false);
});
