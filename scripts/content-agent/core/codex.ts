import { spawn, type ChildProcess, type StdioOptions } from "node:child_process";
import { accessSync, closeSync, constants, openSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { isInside } from "../../content-worker/core/workdir.ts";

/** Busca `codex` en PATH; solo se soporta el layout del cask de Homebrew (<versión>/bin/codex). */
export function findCodex(
  pathEnv: string | undefined,
): { bin: string; real: string; installDir: string } | null {
  for (const dir of (pathEnv ?? "").split(path.delimiter)) {
    if (!dir) continue;
    const bin = path.join(dir, "codex");
    try {
      accessSync(bin, constants.X_OK);
      const real = realpathSync(bin);
      const installDir = path.dirname(path.dirname(real));
      if (path.join(installDir, "bin", "codex") !== real) return null;
      return { bin, real, installDir };
    } catch {
      continue;
    }
  }
  return null;
}

/** Plantilla de config.toml (verificada con --strict-config en codex 0.163.0). */
export function buildCodexConfig(opts: { installDir: string; agentDir: string }): string {
  const q = (s: string) => JSON.stringify(s);
  // Temporales del agente: dentro de su carpeta (el sandbox deniega /tmp y :tmpdir del sistema).
  const tmp = path.join(opts.agentDir, "tmp");
  return `# Generado por scripts/content-agent/text-agent.ts en cada ejecución. No editar a mano.
model_reasoning_effort = "medium"
approval_policy = "never"
web_search = "live"
default_permissions = "rumbo-agent"
check_for_update_on_startup = false

[history]
persistence = "none"

[analytics]
enabled = false

[feedback]
enabled = false

[features]
apps = false
plugins = false
remote_plugin = false
multi_agent = false
memories = false
hooks = false
browser_use = false
browser_use_external = false
computer_use = false
in_app_browser = false
image_generation = false
goals = false
tool_suggest = false
skill_mcp_dependency_install = false

[skills.bundled]
enabled = false

[shell_environment_policy]
inherit = "none"
set = { PATH = "/usr/bin:/bin:/usr/sbin:/sbin", HOME = ${q(opts.agentDir)}, TMPDIR = ${q(tmp)}, TMP = ${q(tmp)}, TEMP = ${q(tmp)}, TMPPREFIX = ${q(path.join(tmp, "zsh"))}, LANG = "C.UTF-8" }

[permissions.rumbo-agent]
extends = ":workspace"

[permissions.rumbo-agent.filesystem]
":root" = "deny"
":minimal" = "read"
":tmpdir" = "deny"
"/tmp" = "deny"
"/private/tmp" = "deny"
${q(opts.installDir)} = "read"
`;
}

/** argv de `codex exec` (sin el binario). Sin -s/--sandbox: el perfil de permisos manda. */
export function codexArgs(opts: { agentDir: string; reportFile: string; model?: string }): string[] {
  return [
    "exec",
    "--strict-config",
    "--skip-git-repo-check",
    "--ephemeral",
    "--ignore-rules",
    "-C",
    opts.agentDir,
    "-o",
    opts.reportFile,
    ...(opts.model ? ["-m", opts.model] : []),
    "-",
  ];
}

/** Entorno completo del proceso codex (equivale a `env -i`). */
export function codexEnv(opts: { home: string; codexHome: string }): Record<string, string> {
  return {
    PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
    HOME: opts.home,
    CODEX_HOME: opts.codexHome,
    LANG: "en_US.UTF-8",
  };
}

export type RunResult = { code: number | null; signal: NodeJS.Signals | null; timedOut: boolean };

/** Lanza el proceso en su propio grupo; SIGTERM al llegar al timeout y SIGKILL 10 s después. */
export function runWithTimeout(
  cmd: string,
  args: string[],
  opts: { env: Record<string, string>; cwd: string; stdinFile?: string; timeoutMs: number },
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const stdinFd = opts.stdinFile ? openSync(opts.stdinFile, "r") : null;
    const stdio: StdioOptions = [stdinFd ?? "ignore", "inherit", "inherit"];
    const child: ChildProcess = spawn(cmd, args, {
      env: opts.env as NodeJS.ProcessEnv,
      cwd: opts.cwd,
      stdio,
      detached: true,
    });
    if (stdinFd !== null) closeSync(stdinFd);
    let timedOut = false;
    const killGroup = (sig: NodeJS.Signals) => {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, sig);
      } catch {
        // el grupo ya terminó
      }
    };
    let killTimer: NodeJS.Timeout | undefined;
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup("SIGTERM");
      killTimer = setTimeout(() => killGroup("SIGKILL"), 10_000);
    }, opts.timeoutMs);
    const forward = (sig: NodeJS.Signals) => () => killGroup(sig);
    const onInt = forward("SIGINT");
    const onTerm = forward("SIGTERM");
    process.on("SIGINT", onInt);
    process.on("SIGTERM", onTerm);
    const cleanup = () => {
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      process.off("SIGINT", onInt);
      process.off("SIGTERM", onTerm);
    };
    child.on("error", (err) => {
      cleanup();
      reject(err);
    });
    child.on("exit", (code, signal) => {
      // Asegura que no queden hijos del grupo vivos tras la salida del proceso principal.
      killGroup("SIGKILL");
      cleanup();
      resolve({ code, signal, timedOut });
    });
  });
}

/** Lanza Error si el directorio (resuelto) está en /tmp, /private/tmp o el tmpdir del sistema. */
export function assertNotInTmp(dir: string): void {
  const candidates = new Set<string>([path.resolve(dir)]);
  // realpath del ancestro existente más cercano, por si el directorio aún no existe.
  let cur = path.resolve(dir);
  const rest: string[] = [];
  for (;;) {
    try {
      candidates.add(path.join(realpathSync(cur), ...rest.reverse()));
      break;
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) break;
      rest.push(path.basename(cur));
      cur = parent;
    }
  }
  const tmps = new Set<string>(["/tmp", "/private/tmp", os.tmpdir()]);
  try {
    tmps.add(realpathSync(os.tmpdir()));
  } catch {
    // ignorar
  }
  for (const c of candidates) {
    for (const t of tmps) {
      if (isInside(t, c)) {
        throw new Error(
          `El directorio de trabajo no puede estar en /tmp ni en $TMPDIR (el sandbox los deniega): ${dir}`,
        );
      }
    }
  }
}
