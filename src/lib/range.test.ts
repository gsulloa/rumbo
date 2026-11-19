import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRange } from "./range.ts";

test("parseRange", () => {
  const cases: [string | null, number, unknown][] = [
    [null, 1000, null],
    ["", 1000, null],
    ["items=0-1", 1000, null],
    ["bytes=0-1", 1000, { start: 0, end: 1 }],
    ["bytes=0-", 1000, { start: 0, end: 999 }],
    ["bytes=500-", 1000, { start: 500, end: 999 }],
    ["bytes=0-5000", 1000, { start: 0, end: 999 }],
    ["bytes=-200", 1000, { start: 800, end: 999 }],
    ["bytes=-5000", 1000, { start: 0, end: 999 }],
    ["bytes=1000-", 1000, "unsatisfiable"],
    ["bytes=1000-1001", 1000, "unsatisfiable"],
    ["bytes=-0", 1000, "unsatisfiable"],
    ["bytes=5-2", 1000, null],
    ["bytes=0-1,5-6", 1000, null],
    ["bytes=abc", 1000, null],
    ["bytes=-", 1000, null],
    ["Bytes=0-1", 1000, { start: 0, end: 1 }],
    ["bytes=0-", 0, "unsatisfiable"],
  ];
  for (const [header, size, expected] of cases) {
    assert.deepEqual(parseRange(header, size), expected, `${header} / ${size}`);
  }
});
