import { spawnSync } from "node:child_process";

export type WorkerCall = { code: number; stdout: string; stderr: string };

/**
 * Ejecuta `pnpm -s content-worker <args>` desde la raíz del repo. Los argumentos van como array
 * (sin shell). Con `echo`, reenvía stdout/stderr al terminar.
 */
export function worker(repoRoot: string, args: string[], opts: { echo?: boolean } = {}): WorkerCall {
  const res = spawnSync("pnpm", ["-s", "content-worker", ...args], {
    cwd: repoRoot,
    env: process.env,
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const call: WorkerCall = res.error
    ? { code: 1, stdout: "", stderr: res.error.message }
    : { code: res.status ?? 1, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
  if (opts.echo) {
    if (call.stdout) process.stdout.write(call.stdout);
    if (call.stderr) process.stderr.write(call.stderr);
  }
  return call;
}

/** Últimas `n` líneas no vacías de stderr (o stdout si stderr está vacío), unidas con " | ". */
export function tailText(call: WorkerCall, n = 5): string {
  const text = call.stderr.trim() !== "" ? call.stderr : call.stdout;
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "")
    .slice(-n)
    .join(" | ");
}
