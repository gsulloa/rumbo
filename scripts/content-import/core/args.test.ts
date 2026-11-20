import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ImportError } from "./errors.ts";
import { parseCli } from "./args.ts";

function usageError(argv: string[]) {
  return assert.throws(
    () => parseCli(argv),
    (e: unknown) => e instanceof ImportError && e.code === "usage",
  );
}

describe("parseCli", () => {
  it("help", () => {
    assert.deepEqual(parseCli(["--help"]), { kind: "help" });
    assert.deepEqual(parseCli(["-h"]), { kind: "help" });
  });

  it("falta dir", () => usageError([]));
  it("rechaza --email", () => usageError(["--email", "a@b.cl", "--dir", "/tmp/c"]));
  it("rechaza --email=", () => usageError(["--email=a@b.cl", "--dir", "/tmp/c"]));
  it("flag desconocido", () => usageError(["--dir", "/tmp/c", "--nope"]));
  it("only con slug inválido", () => usageError(["--dir", "/tmp/c", "--only", "No Valido"]));

  it("defaults", () => {
    assert.deepEqual(parseCli(["--dir", "/tmp/c"]), {
      kind: "run",
      args: {
        dir: "/tmp/c",
        only: null,
        commit: false,
        skipAudio: false,
        skipRoutes: false,
        force: false,
      },
    });
  });

  it("todos los flags", () => {
    assert.deepEqual(
      parseCli([
        "--dir", "/tmp/x", "--only", "mi-ruta",
        "--commit", "--skip-audio", "--skip-routes", "--force",
      ]),
      {
        kind: "run",
        args: {
          dir: "/tmp/x",
          only: "mi-ruta",
          commit: true,
          skipAudio: true,
          skipRoutes: true,
          force: true,
        },
      },
    );
  });
});
