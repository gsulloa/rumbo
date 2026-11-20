import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { ImportError } from "../../content-import/core/errors.ts";

export type TtsItem = { id: string; title: string; text: string; out: string };
export type TtsResult = {
  id: string;
  status: "generated" | "error";
  error?: string;
  durationSeconds?: number;
  bytes?: number;
};

/** Ejecuta Kokoro en modo manifiesto (scripts/tts/kokoro_generate.py --manifest). */
export async function runKokoro(
  items: TtsItem[],
  opts: {
    scratchDir: string;
    voice: string;
    device: "cpu" | "mps";
    log: (line: string) => void;
  },
): Promise<TtsResult[]> {
  await mkdir(opts.scratchDir, { recursive: true });
  const manifest = path.join(opts.scratchDir, "manifest.json");
  const report = path.join(opts.scratchDir, "report.json");
  await writeFile(manifest, JSON.stringify({ items }), "utf8");
  opts.log(`Kokoro: ${items.length} audio(s), voz ${opts.voice}…`);
  try {
    const code = await new Promise<number>((resolve, reject) => {
      const child = spawn(
        "uv",
        [
          "run",
          "scripts/tts/kokoro_generate.py",
          "--manifest",
          manifest,
          "--report",
          report,
          "--voice",
          opts.voice,
          "--device",
          opts.device,
        ],
        // stdout del hijo a stderr: el stdout del worker queda para JSON/resúmenes.
        { stdio: ["ignore", 2, 2] },
      );
      child.on("error", reject);
      child.on("close", (c) => resolve(c ?? 1));
    }).catch((err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") {
        throw new ImportError("tts", "No se encontró uv; ver docs/tts.md (asdf + .tool-versions)");
      }
      throw new ImportError("tts", `No se pudo ejecutar Kokoro: ${err.message}`);
    });

    let parsed: { items?: TtsResult[] } | null = null;
    try {
      parsed = JSON.parse(await readFile(report, "utf8")) as { items?: TtsResult[] };
    } catch {
      parsed = null;
    }
    if (!parsed?.items || code === 2) {
      throw new ImportError("tts", `Kokoro falló (código ${code}); revisa la salida anterior`);
    }
    return parsed.items;
  } finally {
    await rm(manifest, { force: true });
    await rm(report, { force: true });
  }
}
