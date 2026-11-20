import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

const files = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n").filter(Boolean);

test("sin carpeta content/ versionada", () => {
  assert.deepEqual(files.filter((f) => f.startsWith("content/")), []);
});

test("sin JSON de guías versionados", () => {
  assert.deepEqual(files.filter((f) => /(^|\/)guide\.[a-z]{2}\.json$/.test(f)), []);
});

test("sin audio versionado fuera de public/fixtures/audio/", () => {
  assert.deepEqual(
    files.filter((f) => /\.(mp3|wav|m4a|aac|ogg)$/i.test(f) && !f.startsWith("public/fixtures/audio/")),
    [],
  );
});
