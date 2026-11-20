import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ImportError } from "../../content-import/core/errors.ts";
import { assertOutsideRepo, isInside, resolveWorkDir } from "./workdir.ts";

describe("isInside", () => {
  it("detecta hijos, hermanos con prefijo común y padres", () => {
    assert.equal(isInside("/a/b", "/a/b/c"), true);
    assert.equal(isInside("/a/b", "/a/bc"), false);
    assert.equal(isInside("/a/b", "/a"), false);
    assert.equal(isInside("/a/b", "/a/b"), true);
  });
});

describe("resolveWorkDir", () => {
  it("usa ~/.cache/rumbo-worker por defecto", () => {
    assert.equal(resolveWorkDir({}, "/repo", "/home/x"), "/home/x/.cache/rumbo-worker");
  });

  it("respeta RUMBO_WORKER_DIR fuera del repo", () => {
    assert.equal(resolveWorkDir({ RUMBO_WORKER_DIR: "/tmp/w" }, "/repo", "/home/x"), "/tmp/w");
  });

  it("rechaza un directorio dentro del repo", () => {
    assert.throws(
      () => resolveWorkDir({ RUMBO_WORKER_DIR: "/repo/tmp" }, "/repo", "/home/x"),
      (e: unknown) => e instanceof ImportError && e.code === "config",
    );
  });
});

describe("assertOutsideRepo", () => {
  it("rechaza archivos del repo y acepta los de fuera", () => {
    assert.throws(
      () => assertOutsideRepo("/repo/content/a.json", "/repo"),
      (e: unknown) => e instanceof ImportError && e.code === "usage",
    );
    assert.doesNotThrow(() => assertOutsideRepo("/tmp/a.json", "/repo"));
  });
});
