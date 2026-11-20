import { mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ImportError } from "../../content-import/core/errors.ts";

/** `true` si `child` es `parent` o está dentro de él. */
export function isInside(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  if (rel === "") return true;
  return !rel.startsWith("..") && !path.isAbsolute(rel);
}

export function resolveWorkDir(
  env: Record<string, string | undefined>,
  repoRoot: string,
  home: string = os.homedir(),
): string {
  const dir = path.resolve(env.RUMBO_WORKER_DIR || path.join(home, ".cache", "rumbo-worker"));
  if (isInside(path.resolve(repoRoot), dir)) {
    throw new ImportError("config", `RUMBO_WORKER_DIR debe estar fuera del repo: ${dir}`);
  }
  return dir;
}

export function assertOutsideRepo(file: string, repoRoot: string): void {
  const abs = path.resolve(file);
  if (isInside(path.resolve(repoRoot), abs)) {
    throw new ImportError(
      "usage",
      `El archivo ${file} está dentro del repo; los textos viven fuera (RUMBO_WORKER_DIR)`,
    );
  }
}

export async function ensureWorkDirs(
  workDir: string,
): Promise<{ guidesDir: string; ttsDir: string }> {
  const guidesDir = path.join(workDir, "guides");
  const ttsDir = path.join(workDir, "tts");
  await mkdir(guidesDir, { recursive: true });
  await mkdir(ttsDir, { recursive: true });
  return { guidesDir, ttsDir };
}
