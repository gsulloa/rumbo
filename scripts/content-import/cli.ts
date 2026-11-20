import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isInside } from "../content-worker/core/workdir.ts";
import { parseCli } from "./core/args.ts";
import { HELP_TEXT } from "./core/args.ts";
import { commitPlan } from "./core/commit.ts";
import { connectScriptDb, describeDatabase, scriptDatabaseUrl } from "./core/db.ts";
import { ImportError, errorText, exitCodeFor } from "./core/errors.ts";
import { loadContent } from "./core/load.ts";
import { buildPlan, selectOnly } from "./core/plan.ts";
import { renderErrors, renderPlan, renderSummary } from "./core/render.ts";
import { findUserIdByEmail, loadSnapshot } from "./core/repo.ts";

// Raíz real del repo, derivada de la ubicación de este script (no del cwd).
const REPO_ROOT = resolve(fileURLToPath(import.meta.url), "..", "..", "..");

async function main(argv: string[]): Promise<number> {
  if (!existsSync("scripts/content-import/cli.ts")) {
    console.error("Error: ejecuta el comando desde la raíz del repo (pnpm content-import).");
    return 2;
  }
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // .env.local es opcional
  }

  const parsed = parseCli(argv);
  if (parsed.kind === "help") {
    console.log(HELP_TEXT);
    return 0;
  }
  const { args } = parsed;

  if (isInside(REPO_ROOT, resolve(args.dir))) {
    console.error("Error: la carpeta de contenido debe estar fuera del repo (el contenido vive en la DB).");
    return 2;
  }

  const loaded = await loadContent(args.dir, { skipAudio: args.skipAudio });
  if (!loaded.ok) {
    console.error(renderErrors(loaded.errors));
    return 1;
  }
  let content = loaded.content;
  if (args.only) {
    const selected = selectOnly(content, args.only);
    if (!selected) {
      console.error(`Error: no hay ningún lugar, guía o ruta con slug '${args.only}'`);
      return 2;
    }
    content = selected;
  }

  const url = scriptDatabaseUrl(process.env);
  console.log(`Base de datos: ${describeDatabase(url)}`);
  console.log(`Modo: ${args.commit ? "COMMIT" : "DRY-RUN"}`);
  const { db, close } = connectScriptDb(url);
  try {
    const userId = await findUserIdByEmail(db, args.email);
    if (!userId) {
      console.error(`Error: no existe un usuario con el email ${args.email}. Inicia sesión una vez en la app.`);
      return 3;
    }

    const snapshot = await loadSnapshot(db, userId);
    const plan = buildPlan(content, snapshot, {
      force: args.force,
      skipAudio: args.skipAudio,
      skipRoutes: args.skipRoutes,
      only: args.only,
    });
    console.log(renderPlan(plan, { commit: args.commit, skipAudio: args.skipAudio }));

    if (plan.blocking) return 1;
    if (!args.commit) return 0;

    const blobToken = process.env.BLOB_READ_WRITE_TOKEN || null;
    const hasUploads = plan.guides.some((g) => g.audio.some((a) => a.action === "upload"));
    if (hasUploads && !blobToken) {
      console.error(
        "Error: falta BLOB_READ_WRITE_TOKEN; usa --skip-audio para importar solo texto",
      );
      return 2;
    }

    const summary = await commitPlan(plan, snapshot, {
      db,
      userId,
      blobToken,
      log: (line) => console.log(line),
    });
    console.log(renderSummary(summary));
    return summary.failed ? 4 : 0;
  } finally {
    await close();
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
