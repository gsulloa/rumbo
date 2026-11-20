import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ImportError } from "../../content-import/core/errors.ts";
import { parseWorkerCli } from "./args.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const ENV = { RUMBO_OWNER_EMAIL: "yo@example.com" };

function usageError(argv: string[], env: Record<string, string | undefined> = ENV) {
  assert.throws(
    () => parseWorkerCli(argv, env),
    (e: unknown) => e instanceof ImportError && e.code === "usage",
  );
}

function run(argv: string[], env: Record<string, string | undefined> = ENV) {
  const r = parseWorkerCli(argv, env);
  assert.equal(r.kind, "run");
  return (r as { kind: "run"; cmd: Record<string, unknown> }).cmd;
}

describe("parseWorkerCli", () => {
  it("toma el email del entorno", () => {
    assert.equal(run(["stats"]).email, "yo@example.com");
  });

  it("--email gana sobre el entorno", () => {
    assert.equal(run(["stats", "--email", "otro@example.com"]).email, "otro@example.com");
  });

  it("falla sin email", () => usageError(["stats"], {}));

  it("falla con un email inválido", () => usageError(["stats", "--email", "no-es-email"]));

  it("falla con un subcomando desconocido o ausente", () => {
    usageError(["nada"]);
    usageError([]);
  });

  it("falla con un uuid inválido", () => usageError(["claim", "no-uuid"]));

  it("claim acepta un uuid y dry-run por defecto", () => {
    const cmd = run(["claim", ID]);
    assert.equal(cmd.commit, false);
    assert.equal(cmd.id, ID);
  });

  it("audio exige exactamente una forma", () => {
    usageError(["audio"]);
    usageError(["audio", "plaza-redonda", "--missing"]);
    usageError(["audio", "--missing", "--request", ID]);
    assert.equal(run(["audio", "--missing"]).missing, true);
    assert.equal(run(["audio", "--request", ID]).request, ID);
  });

  it("--preview-dir es incompatible con --commit y --request", () => {
    usageError(["audio", "plaza-redonda", "--preview-dir", "/tmp/x", "--commit"]);
    usageError(["audio", "--request", ID, "--preview-dir", "/tmp/x"]);
    assert.equal(run(["audio", "plaza-redonda", "--preview-dir", "/tmp/x"]).previewDir, "/tmp/x");
  });

  it("limita --limit entre 1 y 200", () => {
    usageError(["queue", "--limit", "0"]);
    usageError(["queue", "--limit", "201"]);
    assert.equal(run(["queue", "--limit", "200"]).limit, 200);
    assert.equal(run(["queue"]).limit, 50);
    assert.equal(run(["run"]).limit, 20);
  });

  it("apply-guide exige archivos", () => {
    usageError(["apply-guide"]);
    assert.deepEqual(run(["apply-guide", "/tmp/a.json", "/tmp/b.json"]).files, [
      "/tmp/a.json",
      "/tmp/b.json",
    ]);
  });

  it("queue acepta --count text y rechaza otros valores", () => {
    assert.equal(run(["queue", "--count", "text"]).count, "text");
    usageError(["queue", "--count", "otro"]);
  });

  it("rechaza opciones que no corresponden", () => {
    usageError(["queue", "--keep"]);
    usageError(["stats", "--commit"]);
  });

  it("fail exige --reason", () => {
    usageError(["fail", ID]);
    assert.equal(run(["fail", ID, "--reason", " x "]).reason, "x");
  });
});
