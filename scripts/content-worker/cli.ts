import { existsSync } from "node:fs";
import { describeDatabase, scriptDatabaseUrl } from "../content-import/core/db.ts";
import { ImportError, errorText, exitCodeFor } from "../content-import/core/errors.ts";
import { HELP_TEXT, parseWorkerCli } from "./core/args.ts";
import {
  runApplyGuide,
  runApplyRoute,
  runAudio,
  runCatalog,
  runQueue,
  runRun,
  runShow,
  runStats,
  runTransition,
  type WorkerContext,
} from "./core/commands.ts";
import { ensureWorkDirs, resolveWorkDir } from "./core/workdir.ts";

const JSON_COMMANDS = new Set(["queue", "show", "stats", "catalog"]);

async function main(argv: string[]): Promise<number> {
  if (!existsSync("scripts/content-worker/cli.ts")) {
    console.error("Error: ejecuta el comando desde la raíz del repo (pnpm content-worker).");
    return 2;
  }
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // .env.local es opcional
  }

  const parsed = parseWorkerCli(argv);
  if (parsed.kind === "help") {
    console.log(HELP_TEXT);
    return 0;
  }
  const { cmd } = parsed;

  const repoRoot = process.cwd();
  const workDir = resolveWorkDir(process.env, repoRoot);
  await ensureWorkDirs(workDir);
  const url = scriptDatabaseUrl(process.env);

  // stdout debe ser JSON puro en queue/show/stats (y el número de `queue --count`).
  const quiet = JSON_COMMANDS.has(cmd.name);
  const header = quiet ? console.error : console.log;
  header(`Base de datos: ${describeDatabase(url)}`);
  if ("commit" in cmd) header(`Modo: ${cmd.commit ? "COMMIT" : "DRY-RUN"}`);

  const ctx: WorkerContext = {
    url,
    workDir,
    repoRoot,
    blobToken: process.env.BLOB_READ_WRITE_TOKEN || null,
    log: (line) => console.log(line),
  };

  switch (cmd.name) {
    case "queue":
      return runQueue(ctx, cmd);
    case "show":
      return runShow(ctx, cmd);
    case "stats":
      return runStats(ctx);
    case "claim":
    case "done":
    case "fail":
      return runTransition(ctx, cmd);
    case "apply-guide":
      return runApplyGuide(ctx, cmd);
    case "catalog":
      return runCatalog(ctx, cmd);
    case "apply-route":
      return runApplyRoute(ctx, cmd);
    case "audio":
      return runAudio(ctx, cmd);
    case "run":
      return runRun(ctx, cmd);
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    if (err instanceof ImportError) console.error(`Error: ${err.message}`);
    else console.error(`Error inesperado: ${errorText(err)}`);
    process.exitCode = exitCodeFor(err);
  },
);
