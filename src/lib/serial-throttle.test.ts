import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createSerialThrottle } from "./serial-throttle.ts";

function setup() {
  let t = 0;
  const throttle = createSerialThrottle({
    minIntervalMs: 1100,
    now: () => t,
    sleep: async (ms) => {
      t += ms;
    },
  });
  return { throttle, now: () => t, advance: (ms: number) => (t += ms) };
}

describe("createSerialThrottle", () => {
  it("separa los inicios", async () => {
    const { throttle, now } = setup();
    const starts: number[] = [];
    await Promise.all([1, 2, 3].map(() => throttle(async () => void starts.push(now()))));
    assert.deepEqual(starts, [0, 1100, 2200]);
  });
  it("un error no rompe la cola", async () => {
    const { throttle, now } = setup();
    const starts: number[] = [];
    const a = throttle(async () => void starts.push(now()));
    const b = throttle(async () => {
      throw new Error("boom");
    });
    const c = throttle(async () => void starts.push(now()));
    await a;
    await assert.rejects(b, /boom/);
    await c;
    assert.deepEqual(starts, [0, 2200]);
  });
  it("tras un hueco largo no espera", async () => {
    const { throttle, now, advance } = setup();
    await throttle(async () => {});
    advance(5000);
    const before = now();
    let start = -1;
    await throttle(async () => void (start = now()));
    assert.equal(start, before);
  });
});
