import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertNotInTmp,
  buildCodexConfig,
  codexArgs,
  codexEnv,
  runWithTimeout,
} from "./codex.ts";

describe("buildCodexConfig", () => {
  const cfg = buildCodexConfig({
    installDir: "/opt/homebrew/Caskroom/codex/0.163.0",
    agentDir: "/home/x/.cache/rumbo-worker/agent",
  });
  it("contiene las claves de seguridad", () => {
    for (const s of [
      'approval_policy = "never"',
      'web_search = "live"',
      'default_permissions = "rumbo-agent"',
      '":root" = "deny"',
      'inherit = "none"',
      '"/opt/homebrew/Caskroom/codex/0.163.0" = "read"',
      'HOME = "/home/x/.cache/rumbo-worker/agent"',
      'TMPDIR = "/home/x/.cache/rumbo-worker/agent/tmp"',
      'TMP = "/home/x/.cache/rumbo-worker/agent/tmp"',
      'TEMP = "/home/x/.cache/rumbo-worker/agent/tmp"',
      'TMPPREFIX = "/home/x/.cache/rumbo-worker/agent/tmp/zsh"',
      '":tmpdir" = "deny"',
      '"/tmp" = "deny"',
      '"/private/tmp" = "deny"',
    ]) {
      assert.ok(cfg.includes(s), s);
    }
  });
  it("prepareAgentDir crea agent/tmp", () => {
    const src = readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "text-agent.ts"),
      "utf8",
    );
    assert.ok(/\["", "places", "refs", "guides", "tmp", "catalog", "routes"\]/.test(src));
  });
  it("no abre el sandbox", () => {
    assert.ok(!cfg.includes("sandbox_mode"));
    assert.ok(!cfg.includes("network_access = true"));
  });
});

describe("codexArgs", () => {
  const base = { agentDir: "/a", reportFile: "/r.md" };
  it("no incluye flags de sandbox y termina en -", () => {
    const args = codexArgs(base);
    assert.ok(!args.includes("-s") && !args.includes("--sandbox"));
    assert.ok(!args.some((a) => a.startsWith("--dangerously")));
    assert.equal(args.at(-1), "-");
    assert.equal(args[0], "exec");
  });
  it("-m solo si hay modelo", () => {
    assert.ok(!codexArgs(base).includes("-m"));
    const args = codexArgs({ ...base, model: "gpt-x" });
    assert.equal(args[args.indexOf("-m") + 1], "gpt-x");
  });
});

describe("codexEnv", () => {
  it("tiene exactamente 4 claves", () => {
    const env = codexEnv({ home: "/h", codexHome: "/c" });
    assert.deepEqual(Object.keys(env).sort(), ["CODEX_HOME", "HOME", "LANG", "PATH"]);
  });
});

describe("runWithTimeout", () => {
  it("mata el proceso al llegar al timeout", async () => {
    const t0 = Date.now();
    const r = await runWithTimeout("/bin/sleep", ["5"], {
      env: { PATH: "/usr/bin:/bin" },
      cwd: "/",
      timeoutMs: 200,
    });
    assert.equal(r.timedOut, true);
    assert.ok(Date.now() - t0 < 3000);
  });
  it("devuelve el código de salida", async () => {
    const r = await runWithTimeout("/usr/bin/true", [], {
      env: { PATH: "/usr/bin:/bin" },
      cwd: "/",
      timeoutMs: 5000,
    });
    assert.equal(r.code, 0);
    assert.equal(r.timedOut, false);
  });
});

describe("assertNotInTmp", () => {
  it("rechaza el tmpdir del sistema", () => {
    assert.throws(() => assertNotInTmp(os.tmpdir()), /tmp/);
  });
  it("acepta un directorio bajo el home", () => {
    assert.doesNotThrow(() => assertNotInTmp(path.join(os.homedir(), ".cache", "x")));
  });
});

describe("sin claude en el flujo del agente", () => {
  it("ningún archivo del runner menciona claude", () => {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const root = path.join(dir, "..");
    const files = [
      path.join(root, "run.sh"),
      path.join(root, "text-agent.ts"),
      ...readdirSync(dir)
        .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
        .map((f) => path.join(dir, f)),
    ];
    for (const f of files) {
      assert.ok(!/\bclaude\b/i.test(readFileSync(f, "utf8")), f);
    }
  });
});
