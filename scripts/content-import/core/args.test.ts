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
  it("help sin email", () => {
    assert.deepEqual(parseCli(["--help"]), { kind: "help" });
    assert.deepEqual(parseCli(["-h"]), { kind: "help" });
  });

  it("falta email", () => usageError([]));
  it("email inválido", () => usageError(["--email", "no-es-email"]));
  it("flag desconocido", () => usageError(["--email", "a@b.cl", "--nope"]));
  it("only con slug inválido", () => usageError(["--email", "a@b.cl", "--only", "No Valido"]));

  it("defaults", () => {
    assert.deepEqual(parseCli(["--email", "a@b.cl"]), {
      kind: "run",
      args: {
        email: "a@b.cl",
        dir: "content",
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
        "--email", "a@b.cl", "--dir", "/tmp/x", "--only", "mi-ruta",
        "--commit", "--skip-audio", "--skip-routes", "--force",
      ]),
      {
        kind: "run",
        args: {
          email: "a@b.cl",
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
