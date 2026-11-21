// Runner del agente de contenido (texto). Prepara la cola en archivos, lanza `codex exec` en un
// sandbox sin secretos ni red de shell, y valida y aplica lo que el agente escribió.
// Uso: node scripts/content-agent/text-agent.ts run | probe <archivo-prompt>
import {
  copyFileSync,
  existsSync,
  realpathSync,
} from "node:fs";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { routeSearchBbox } from "../../src/lib/route-requests.ts";
import { isInside, resolveWorkDir } from "../content-worker/core/workdir.ts";
import {
  assertNotInTmp,
  buildCodexConfig,
  codexArgs,
  codexEnv,
  findCodex,
  runWithTimeout,
  type RunResult,
} from "./core/codex.ts";
import {
  checkGuideFiles,
  planOutcomes,
  readResults,
  resolveGuideFile,
  sanitizeReason,
  type UnitPlan,
} from "./core/results.ts";
import { checkRouteDir } from "./core/route-dir.ts";
import {
  agentQueueJson,
  orderCandidates,
  parseQueueOutput,
  type AgentUnit,
} from "./core/units.ts";
import { tailText, worker } from "./core/worker.ts";

class ConfigError extends Error {}

type Config = {
  repo: string;
  workDir: string;
  agentDir: string;
  reportFile: string;
  maxGuides: number;
  maxRoutes: number;
  timeoutMin: number;
  model: string | undefined;
  codexHome: string;
  codex: { real: string; installDir: string };
};

const USAGE =
  "Uso: node scripts/content-agent/text-agent.ts run | probe <archivo-prompt>";

function intEnv(name: string, def: number, min: number, max: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return def;
  if (!/^[0-9]+$/.test(raw) || Number(raw) < min || Number(raw) > max) {
    throw new ConfigError(`${name} debe ser un entero entre ${min} y ${max} (recibido: ${raw})`);
  }
  return Number(raw);
}

function real(p: string): string | null {
  try {
    return realpathSync(p);
  } catch {
    return null;
  }
}

function loadConfig(): Config {
  const repo = process.cwd();
  if (!existsSync("scripts/content-worker/cli.ts")) {
    throw new ConfigError("ejecuta el comando desde la raíz del repo");
  }
  let workDir: string;
  try {
    workDir = resolveWorkDir(process.env, repo);
    assertNotInTmp(workDir);
  } catch (e) {
    throw new ConfigError(e instanceof Error ? e.message : String(e));
  }
  const maxGuides = intEnv("MAX_GUIDES", 3, 1, 10);
  const maxRoutes = intEnv("MAX_ROUTES", 1, 0, 3);
  const timeoutMin = intEnv("CODEX_TIMEOUT_MIN", 30, 1, 180);
  const model = process.env.CODEX_MODEL || undefined;
  if (model !== undefined && !/^[A-Za-z0-9._:-]{1,64}$/.test(model)) {
    throw new ConfigError("CODEX_MODEL tiene caracteres no permitidos");
  }
  const codexHome = path.resolve(
    process.env.RUMBO_CODEX_HOME || path.join(os.homedir(), ".codex-rumbo"),
  );
  const codexHomeReal = real(codexHome) ?? codexHome;
  const userCodex = real(path.join(os.homedir(), ".codex"));
  if (userCodex !== null && codexHomeReal === userCodex) {
    throw new ConfigError(
      "RUMBO_CODEX_HOME no puede ser ~/.codex: el runner sobrescribe su config.toml; usa un directorio dedicado",
    );
  }
  if (isInside(real(repo) ?? repo, codexHomeReal) || isInside(workDir, codexHomeReal)) {
    throw new ConfigError("RUMBO_CODEX_HOME no puede estar dentro del repo ni de RUMBO_WORKER_DIR");
  }
  if (!existsSync(path.join(codexHome, "auth.json"))) {
    throw new ConfigError(
      `Falta el login de Codex: ejecuta una vez \`CODEX_HOME=${codexHome} codex login\``,
    );
  }
  const found = findCodex(process.env.PATH);
  if (!found) {
    throw new ConfigError(
      "No se encontró codex (instalado con el cask de Homebrew: <versión>/bin/codex) en PATH",
    );
  }
  return {
    repo,
    workDir,
    agentDir: path.join(workDir, "agent"),
    reportFile: path.join(workDir, "agent-report.md"),
    maxGuides,
    maxRoutes,
    timeoutMin,
    model,
    codexHome,
    codex: { real: found.real, installDir: found.installDir },
  };
}

async function prepareAgentDir(cfg: Config): Promise<void> {
  const prev = `${cfg.agentDir}.prev`;
  await rm(prev, { recursive: true, force: true });
  if (existsSync(cfg.agentDir)) await rename(cfg.agentDir, prev);
  for (const sub of ["", "places", "refs", "guides", "tmp", "catalog", "routes"]) {
    await mkdir(path.join(cfg.agentDir, sub), { recursive: true });
  }
  const refs = path.join(cfg.agentDir, "refs");
  copyFileSync(path.join(cfg.repo, "scripts/content-agent/prompt.md"), path.join(refs, "prompt.md"));
  copyFileSync(
    path.join(cfg.repo, "src/lib/content/guide-content.ts"),
    path.join(refs, "guide-content.ts"),
  );
  copyFileSync(path.join(cfg.repo, "src/lib/content/common.ts"), path.join(refs, "common.ts"));
  copyFileSync(
    path.join(cfg.repo, "src/lib/content/place-content.ts"),
    path.join(refs, "place-content.ts"),
  );
  copyFileSync(
    path.join(cfg.repo, "src/lib/content/route-content.ts"),
    path.join(refs, "route-content.ts"),
  );
}

async function launchCodex(
  cfg: Config,
  promptText: string,
  timeoutMin: number = cfg.timeoutMin,
): Promise<RunResult> {
  await mkdir(cfg.codexHome, { recursive: true, mode: 0o700 });
  const configFile = path.join(cfg.codexHome, "config.toml");
  await writeFile(
    configFile,
    buildCodexConfig({ installDir: cfg.codex.installDir, agentDir: cfg.agentDir }),
    { mode: 0o600 },
  );
  await chmod(configFile, 0o600);
  const promptFile = path.join(cfg.workDir, "agent-prompt.md");
  await writeFile(promptFile, promptText);
  await rm(cfg.reportFile, { force: true });
  console.log(`codex: ${cfg.codex.real} (timeout ${timeoutMin} min)`);
  const res = await runWithTimeout(
    cfg.codex.real,
    codexArgs({ agentDir: cfg.agentDir, reportFile: cfg.reportFile, model: cfg.model }),
    {
      env: codexEnv({ home: os.homedir(), codexHome: cfg.codexHome }),
      cwd: cfg.agentDir,
      stdinFile: promptFile,
      timeoutMs: timeoutMin * 60_000,
    },
  );
  if (existsSync(cfg.reportFile)) {
    console.log("--- reporte del agente ---");
    console.log(await readFile(cfg.reportFile, "utf8"));
    console.log("--- fin del reporte ---");
  }
  return res;
}

function today(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

type Line = { unit: AgentUnit; outcome: "aplicada" | "fallida" | "omitida"; detail: string };

const label = (u: AgentUnit): string =>
  u.kind === "route" ? `ruta (${u.brief.area.name})` : u.placeSlug;

async function run(cfg: Config): Promise<number> {
  let problems = 0;
  const queueCall = worker(cfg.repo, ["queue", "--backfill"]);
  if (queueCall.code !== 0) {
    console.error(`error: queue falló (código ${queueCall.code}): ${tailText(queueCall)}`);
    return 1;
  }
  const candidates = orderCandidates(parseQueueOutput(JSON.parse(queueCall.stdout)), {
    maxRoutes: cfg.maxRoutes,
  });

  await prepareAgentDir(cfg);
  const units: AgentUnit[] = [];
  const lines: Line[] = [];
  for (const c of candidates) {
    if (units.length >= cfg.maxGuides) break;
    const unitId = `u${units.length + 1}`;
    if (c.requestId !== null) {
      const claim = worker(cfg.repo, ["claim", c.requestId, "--commit"], { echo: true });
      if (claim.code !== 0) {
        console.log(`se omite ${c.placeSlug ?? "una ruta"} (claim falló)`);
        continue;
      }
    }
    if (c.kind === "route") {
      const bbox = routeSearchBbox(c.brief);
      const cat = worker(cfg.repo, ["catalog", "--bbox", bbox.join(","), "--limit", "200"]);
      let catalogJson: Record<string, unknown> | null = null;
      if (cat.code === 0) {
        try {
          catalogJson = JSON.parse(cat.stdout) as Record<string, unknown>;
        } catch {
          catalogJson = null;
        }
      }
      if (catalogJson === null) {
        const why = `no se pudo leer el catálogo de la zona: ${cat.code === 0 ? "JSON inválido" : tailText(cat)}`;
        const f = worker(
          cfg.repo,
          ["fail", c.requestId, "--reason", sanitizeReason(why), "--commit"],
          { echo: true },
        );
        if (f.code !== 0) problems++;
        console.log(`se omite la ruta (${c.brief.area.name}): ${why}`);
        problems++;
        continue;
      }
      await writeFile(
        path.join(cfg.agentDir, "catalog", `${unitId}.json`),
        JSON.stringify(
          {
            request: { note: c.note, brief: c.brief, startPlaceSlug: c.startPlaceSlug },
            searchBbox: bbox,
            ...catalogJson,
          },
          null,
          2,
        ),
      );
      await mkdir(path.join(cfg.agentDir, "routes", unitId, "places"), { recursive: true });
      units.push({ ...c, unitId });
      continue;
    }
    const show = worker(cfg.repo, ["show", c.placeSlug]);
    let placeJson: unknown = null;
    if (show.code === 0) {
      try {
        placeJson = JSON.parse(show.stdout);
      } catch {
        placeJson = null;
      }
    }
    if (placeJson === null) {
      const why = `no se pudo leer el lugar: ${show.code === 0 ? "JSON inválido" : tailText(show)}`;
      if (c.requestId !== null) {
        const f = worker(
          cfg.repo,
          ["fail", c.requestId, "--reason", sanitizeReason(why), "--commit"],
          { echo: true },
        );
        if (f.code !== 0) problems++;
      }
      console.log(`se omite ${c.placeSlug}: ${why}`);
      problems++;
      continue;
    }
    await writeFile(
      path.join(cfg.agentDir, "places", `${c.placeSlug}.json`),
      JSON.stringify(placeJson, null, 2),
    );
    units.push({ ...c, unitId });
  }

  if (units.length === 0) {
    console.log("Sin trabajo de texto: no se invoca a codex.");
    return problems > 0 ? 1 : 0;
  }

  const date = today();
  await writeFile(
    path.join(cfg.agentDir, "queue.json"),
    JSON.stringify(agentQueueJson(units, { date, maxGuides: cfg.maxGuides }), null, 2),
  );
  const prompt =
    (await readFile(path.join(cfg.repo, "scripts/content-agent/prompt.md"), "utf8")) +
    `\n\nParámetros de esta ejecución: fecha ${date}, unidades ${units.length}, MAX_GUIDES=${cfg.maxGuides}. Directorio de trabajo: el actual (cwd).\n`;
  let res: RunResult | null = null;
  let fallback = "el agente no produjo resultado";
  const timeoutMin = units.some((u) => u.kind === "route")
    ? Math.max(cfg.timeoutMin, 45)
    : cfg.timeoutMin;
  try {
    res = await launchCodex(cfg, prompt, timeoutMin);
  } catch (e) {
    fallback = `no se pudo lanzar el agente: ${e instanceof Error ? e.message : String(e)}`;
    console.error(`error: ${fallback}`);
    problems++;
  }
  if (res !== null) {
    if (res.timedOut) fallback = `tiempo agotado del agente (${timeoutMin} min)`;
    else if (res.code !== 0) {
      fallback = `el agente terminó con error (código ${res.code ?? res.signal})`;
    }
    if (res.timedOut || res.code !== 0) problems++;
  }

  const parsed = await readResults(path.join(cfg.agentDir, "results.json"));
  let outcome;
  if (parsed.ok) {
    outcome = planOutcomes(units, parsed.results, fallback);
  } else {
    console.error(`error: ${parsed.error}`);
    problems++;
    outcome = planOutcomes(units, null, `${fallback}; ${parsed.error}`);
  }
  if (outcome.ignored.length > 0) {
    console.log(`resultados con unitId desconocido (ignorados): ${outcome.ignored.join(", ")}`);
  }

  const guidesDir = path.join(cfg.agentDir, "guides");
  const entries = new Map<string, string[]>();
  for (const r of parsed.ok ? parsed.results : []) {
    entries.set(r.unitId, [...(entries.get(r.unitId) ?? []), r.status]);
  }
  for (const plan of outcome.plans) {
    const line = await applyPlan(
      cfg,
      plan,
      guidesDir,
      (entries.get(plan.unit.unitId) ?? []).join() === "failed",
    );
    problems += line.problems;
    lines.push(line.line);
  }

  console.log("== resumen ==");
  for (const l of lines) {
    console.log(`${l.unit.unitId} | ${l.unit.kind} | ${label(l.unit)} | ${l.outcome} | ${l.detail}`);
  }
  return problems > 0 ? 1 : 0;
}

async function applyPlan(
  cfg: Config,
  plan: UnitPlan,
  guidesDir: string,
  agentFailed: boolean,
): Promise<{ line: Line; problems: number }> {
  const { unit } = plan;
  let problems = 0;
  let failReason: string | null = plan.action === "fail" ? plan.reason : null;
  // Un `failed` decidido por el agente no es un problema; un resultado ausente o inválido sí.
  if (plan.action === "fail" && !agentFailed) problems++;

  if (plan.action === "apply-route" && unit.kind === "route") {
    const chk = await checkRouteDir(cfg.agentDir, unit.unitId, plan.routeSlug);
    if (!chk.ok) {
      failReason = chk.error;
      problems++;
    } else {
      const applied = worker(
        cfg.repo,
        ["apply-route", chk.dir, "--request", unit.requestId, "--commit"],
        { echo: true },
      );
      if (applied.code !== 0) {
        failReason = `apply-route falló: ${tailText(applied)}`;
        problems++;
      } else {
        let audioFails = 0;
        for (const slug of chk.newPlaceSlugs) {
          const audio = worker(cfg.repo, ["audio", slug, "--commit"], { echo: true });
          if (audio.code !== 0) audioFails++;
        }
        if (audioFails > 0) problems++;
        const extra = chk.newPlaceSlugs.length > 0 ? ` (+${chk.newPlaceSlugs.length} lugares)` : "";
        const audioNote =
          audioFails > 0 ? `; audio falló en ${audioFails}, audio --missing lo reintentará` : "";
        return {
          line: { unit, outcome: "aplicada", detail: `ruta ${plan.routeSlug}${extra}${audioNote}` },
          problems,
        };
      }
    }
  }

  if (plan.action === "apply" && unit.kind !== "route") {
    const paths: string[] = [];
    for (const name of plan.names) {
      const r = await resolveGuideFile(guidesDir, name);
      if (!r.ok) {
        failReason = r.error;
        break;
      }
      paths.push(r.path);
    }
    if (failReason === null) {
      const check = await checkGuideFiles(unit, paths);
      if (!check.ok) failReason = check.error;
    }
    if (failReason !== null) {
      problems++;
    } else {
      const args = [
        "apply-guide",
        ...paths,
        ...(unit.requestId ? ["--request", unit.requestId] : []),
        "--commit",
      ];
      const applied = worker(cfg.repo, args, { echo: true });
      if (applied.code !== 0) {
        failReason = `apply-guide falló: ${tailText(applied)}`;
        problems++;
      } else {
        const audio = worker(cfg.repo, ["audio", unit.placeSlug, "--commit"], { echo: true });
        if (audio.code !== 0) {
          problems++;
          return {
            line: {
              unit,
              outcome: "aplicada",
              detail: `audio falló (código ${audio.code}); audio --missing lo reintentará`,
            },
            problems,
          };
        }
        return { line: { unit, outcome: "aplicada", detail: plan.names.join(", ") }, problems };
      }
    }
  }

  const reason = sanitizeReason(failReason ?? "sin motivo");
  if (unit.requestId === null) {
    console.log(`backfill omitido (${label(unit)}): ${reason}`);
    return { line: { unit, outcome: "omitida", detail: reason }, problems };
  }
  const f = worker(cfg.repo, ["fail", unit.requestId, "--reason", reason, "--commit"], {
    echo: true,
  });
  if (f.code !== 0) problems++;
  return { line: { unit, outcome: "fallida", detail: reason }, problems };
}

async function probe(cfg: Config, promptFile: string): Promise<number> {
  const promptText = await readFile(promptFile, "utf8");
  await prepareAgentDir(cfg);
  await writeFile(path.join(cfg.agentDir, "queue.json"), '{"probe":true}');
  const res = await launchCodex(cfg, promptText);
  if (res.timedOut) {
    console.error(`probe: tiempo agotado (${cfg.timeoutMin} min)`);
    return 1;
  }
  return res.code ?? 1;
}

async function main(argv: string[]): Promise<number> {
  const [cmd, arg] = argv;
  if (!((cmd === "run" && argv.length === 1) || (cmd === "probe" && argv.length === 2))) {
    console.error(USAGE);
    return 2;
  }
  let cfg: Config;
  try {
    cfg = loadConfig();
  } catch (e) {
    if (e instanceof ConfigError) {
      console.error(`Error: ${e.message}`);
      return 2;
    }
    throw e;
  }
  return cmd === "run" ? run(cfg) : probe(cfg, arg);
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  },
);
