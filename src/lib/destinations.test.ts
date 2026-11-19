import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CURATED_DESTINATIONS,
  DEFAULT_DESTINATION_ID,
  parseRecentDestinations,
  pushRecentDestination,
  toExploreDestination,
} from "./destinations.ts";

const mk = (n: number) => ({
  name: `Lugar ${n}`,
  center: { lat: n, lng: n },
  bbox: [n - 1, n - 1, n + 1, n + 1] as [number, number, number, number],
});

describe("CURATED_DESTINATIONS", () => {
  it("tiene bbox ordenado y center dentro", () => {
    for (const d of CURATED_DESTINATIONS) {
      const [w, s, e, n] = d.bbox;
      assert.ok(w < e && s < n, d.id);
      assert.ok(d.center.lng >= w && d.center.lng <= e, d.id);
      assert.ok(d.center.lat >= s && d.center.lat <= n, d.id);
      assert.ok(Math.abs(d.center.lat) <= 90 && Math.abs(d.center.lng) <= 180, d.id);
    }
  });
  it("ids únicos, Valencia primero, incluye toledo", () => {
    const ids = CURATED_DESTINATIONS.map((d) => d.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(CURATED_DESTINATIONS[0].id, DEFAULT_DESTINATION_ID);
    assert.ok(CURATED_DESTINATIONS.length >= 10);
    assert.ok(ids.includes("toledo") && ids.includes("valencia"));
  });
  it("toExploreDestination quita id y country", () => {
    const out = toExploreDestination(CURATED_DESTINATIONS[0]);
    assert.ok(!("id" in out) && !("country" in out));
    assert.deepEqual(Object.keys(out).sort(), ["bbox", "center", "name"]);
  });
});

describe("recientes", () => {
  it("deduplica y lleva al frente", () => {
    const list = [mk(1), mk(2), mk(3)];
    const out = pushRecentDestination(list, mk(3));
    assert.equal(out.length, 3);
    assert.equal(out[0].name, "Lugar 3");
  });
  it("tope 5, más reciente primero, no muta", () => {
    let list: ReturnType<typeof mk>[] = [];
    for (let i = 1; i <= 6; i++) list = pushRecentDestination(list, mk(i));
    assert.equal(list.length, 5);
    assert.equal(list[0].name, "Lugar 6");
    const input = [mk(1)];
    pushRecentDestination(input, mk(2));
    assert.equal(input.length, 1);
  });
  it("parse inválido devuelve []", () => {
    assert.deepEqual(parseRecentDestinations(null), []);
    assert.deepEqual(parseRecentDestinations("x"), []);
    assert.deepEqual(parseRecentDestinations([{ name: "" }]), []);
  });
  it("array de 7 válidos devuelve 5", () => {
    assert.equal(parseRecentDestinations([1, 2, 3, 4, 5, 6, 7].map(mk)).length, 5);
  });
});
