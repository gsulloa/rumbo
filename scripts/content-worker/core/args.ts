import { parseArgs } from "node:util";
import { z } from "zod";
import { slugSchema } from "../../../src/lib/content/common.ts";
import { ImportError } from "../../content-import/core/errors.ts";

type Device = "cpu" | "mps";

export type WorkerCommand =
  | ({ name: "queue"; backfill: boolean; limit: number; count: "text" | "audio" | null })
  | ({ name: "show"; place: string })
  | ({ name: "stats" })
  | ({ name: "claim" | "done"; id: string; commit: boolean })
  | ({ name: "fail"; id: string; reason: string; commit: boolean })
  | ({
      name: "apply-guide";
      files: string[];
      request: string | null;
      force: boolean;
      keep: boolean;
      commit: boolean;
    })
  | ({ name: "catalog"; bbox: [number, number, number, number]; limit: number })
  | ({ name: "apply-route"; dir: string; request: string; keep: boolean; commit: boolean })
  | ({
      name: "audio";
      target: string | null;
      missing: boolean;
      request: string | null;
      limit: number;
      force: boolean;
      previewDir: string | null;
      voice: string;
      device: Device;
      commit: boolean;
    })
  | ({ name: "run"; limit: number; voice: string; device: Device; commit: boolean });

export type ParsedWorkerCli = { kind: "help" } | { kind: "run"; cmd: WorkerCommand };

const SUBCOMMANDS = [
  "queue",
  "show",
  "stats",
  "claim",
  "done",
  "fail",
  "apply-guide",
  "catalog",
  "apply-route",
  "audio",
  "run",
] as const;
type Sub = (typeof SUBCOMMANDS)[number];

const ALLOWED: Record<Sub, string[]> = {
  queue: ["backfill", "limit", "count"],
  show: [],
  stats: [],
  claim: ["commit"],
  done: ["commit"],
  fail: ["commit", "reason"],
  "apply-guide": ["commit", "request", "force", "keep"],
  catalog: ["bbox", "limit"],
  "apply-route": ["commit", "request", "keep"],
  audio: ["commit", "request", "force", "missing", "preview-dir", "voice", "device", "limit"],
  run: ["commit", "limit", "voice", "device"],
};

export const HELP_TEXT = `Uso: pnpm content-worker <subcomando> [opciones]

Procesa las solicitudes de contenido y los huecos (lugares sin guía, guías sin audio al día)
del catálogo común y la cola global (solicitudes de todos los usuarios) directamente contra la base
de datos. Todo lo que escribe es un dry-run salvo con --commit.

Subcomandos:
  queue [--backfill] [--limit N] [--count text|audio]   Cola abierta en JSON (solo lectura)
  show <lugar>                                          Lugar, guías y solicitudes en JSON
  stats                                                 Conteos del catálogo y de la cola en JSON
  claim <id> [--commit]                                 pending -> in_progress
  done <id> [--commit]                                  Marca la solicitud como done
  fail <id> --reason "<motivo>" [--commit]              Marca la solicitud como failed
  apply-guide <archivo...> [--request <id>] [--force] [--keep] [--commit]
                                                        Aplica guías JSON (todas o ninguna)
  catalog --bbox w,s,e,n [--limit N]                    Lugares y rutas curadas de una zona en JSON (solo lectura)
  apply-route <dir> --request <id> [--keep] [--commit]  Aplica una ruta solicitada (lugares nuevos, guías y ruta curada; todo o nada)
  audio <guía|lugar> | --missing | --request <id>
        [--limit N] [--force] [--voice V] [--device cpu|mps]
        [--preview-dir <ruta>] [--commit]               Genera con Kokoro, sube a Blob y registra
  run [--limit N] [--voice V] [--device cpu|mps] [--commit]
                                                        Procesa las solicitudes de audio abiertas

Opciones comunes:
  --commit          Escribe (DB y Blob); sin él es un dry-run
  -h, --help        Muestra esta ayuda

Directorio de trabajo: RUMBO_WORKER_DIR (por defecto ~/.cache/rumbo-worker), fuera del repo.

Códigos de salida:
  0  Correcto
  1  Contenido inválido, desactualizado (stale) o solicitud incompatible
  2  Uso o configuración incorrectos
  4  Error de escritura en la base de datos o en Blob
  5  Falló Kokoro
`;

function usage(message: string): never {
  throw new ImportError("usage", message);
}

function parseLimit(raw: string | undefined, fallback: number, max = 200): number {
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > max) {
    usage(`--limit debe ser un entero entre 1 y ${max} (recibido '${raw}')`);
  }
  return n;
}

function parseBbox(raw: string | undefined): [number, number, number, number] {
  const fail = (): never => usage(`--bbox debe ser w,s,e,n en grados (recibido '${raw ?? ""}')`);
  if (raw === undefined) return fail();
  const parts = raw.split(",");
  if (parts.length !== 4) return fail();
  const nums = parts.map((p) => (p.trim() === "" ? NaN : Number(p)));
  if (!nums.every(Number.isFinite)) return fail();
  const [w, s, e, n] = nums;
  if (w > e || s > n || w < -180 || e > 180 || s < -90 || n > 90) return fail();
  return [w, s, e, n];
}

function parseUuid(raw: string | undefined, label: string): string {
  if (raw === undefined || !z.uuid().safeParse(raw).success) {
    usage(`${label} '${raw ?? ""}' no es un UUID válido`);
  }
  return raw;
}

function parseSlug(raw: string, label: string): string {
  if (!slugSchema.safeParse(raw).success) {
    usage(`${label} '${raw}' no es un slug válido (kebab-case)`);
  }
  return raw;
}

function parseDevice(raw: string | undefined): Device {
  if (raw === undefined) return "cpu";
  if (raw !== "cpu" && raw !== "mps") usage(`--device debe ser cpu o mps (recibido '${raw}')`);
  return raw;
}

export function parseWorkerCli(argv: string[]): ParsedWorkerCli {
  if (argv.includes("--email") || argv.some((a) => a.startsWith("--email="))) {
    usage("--email ya no existe: el worker trabaja sobre el catálogo común (ver docs/content-worker.md)");
  }
  // parseArgs no acepta `--bbox -0.52,...` (valor que empieza por "-"); lo pasamos como `--bbox=...`.
  const args = argv.flatMap((a, i) => {
    if (i > 0 && argv[i - 1] === "--bbox") return [];
    return a === "--bbox" && i + 1 < argv.length ? [`--bbox=${argv[i + 1]}`] : [a];
  });
  let parsed;
  try {
    parsed = parseArgs({
      args,
      strict: true,
      allowPositionals: true,
      options: {
        commit: { type: "boolean" },
        backfill: { type: "boolean" },
        limit: { type: "string" },
        count: { type: "string" },
        reason: { type: "string" },
        request: { type: "string" },
        force: { type: "boolean" },
        keep: { type: "boolean" },
        bbox: { type: "string" },
        missing: { type: "boolean" },
        "preview-dir": { type: "string" },
        voice: { type: "string" },
        device: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (err) {
    usage(`Argumentos inválidos: ${err instanceof Error ? err.message : String(err)}`);
  }
  const { values, positionals } = parsed;
  if (values.help) return { kind: "help" };

  const sub = positionals[0];
  if (!sub || !(SUBCOMMANDS as readonly string[]).includes(sub)) {
    usage(
      `Subcomando ${sub ? `desconocido '${sub}'` : "ausente"}. Usa uno de: ${SUBCOMMANDS.join(", ")}`,
    );
  }
  const name = sub as Sub;
  const rest = positionals.slice(1);

  const common = new Set(["help"]);
  for (const key of Object.keys(values)) {
    if (!common.has(key) && !ALLOWED[name].includes(key)) {
      usage(`La opción --${key} no corresponde al subcomando ${name}`);
    }
  }

  const commit = values.commit ?? false;
  const voice = values.voice ?? "ef_dora";

  const expectPositionals = (min: number, max: number, what: string) => {
    if (rest.length < min || rest.length > max) usage(`${name} espera ${what}`);
  };

  switch (name) {
    case "queue": {
      expectPositionals(0, 0, "ningún argumento posicional");
      let count: "text" | "audio" | null = null;
      if (values.count !== undefined) {
        if (values.count !== "text" && values.count !== "audio") {
          usage(`--count debe ser text o audio (recibido '${values.count}')`);
        }
        count = values.count;
      }
      return {
        kind: "run",
        cmd: {
          name,
          backfill: values.backfill ?? false,
          limit: parseLimit(values.limit, 50),
          count,
        },
      };
    }
    case "show":
      expectPositionals(1, 1, "un <lugar> (slug)");
      return { kind: "run", cmd: { name, place: parseSlug(rest[0], "El lugar") } };
    case "stats":
      expectPositionals(0, 0, "ningún argumento posicional");
      return { kind: "run", cmd: { name } };
    case "claim":
    case "done":
      expectPositionals(1, 1, "un <id> de solicitud");
      return { kind: "run", cmd: { name, id: parseUuid(rest[0], "El id"), commit } };
    case "fail": {
      expectPositionals(1, 1, "un <id> de solicitud");
      const reason = values.reason?.trim();
      if (!reason) usage("fail exige --reason \"<motivo>\" no vacío");
      return {
        kind: "run",
        cmd: { name, id: parseUuid(rest[0], "El id"), reason: reason.slice(0, 2000), commit },
      };
    }
    case "apply-guide":
      if (rest.length === 0) usage("apply-guide espera al menos un archivo JSON");
      return {
        kind: "run",
        cmd: {
          name,
          files: rest,
          request: values.request === undefined ? null : parseUuid(values.request, "--request"),
          force: values.force ?? false,
          keep: values.keep ?? false,
          commit,
        },
      };
    case "catalog":
      expectPositionals(0, 0, "ningún argumento posicional");
      return {
        kind: "run",
        cmd: { name, bbox: parseBbox(values.bbox), limit: parseLimit(values.limit, 200, 300) },
      };
    case "apply-route":
      expectPositionals(1, 1, "un <directorio>");
      if (values.request === undefined) usage("apply-route exige --request <id>");
      return {
        kind: "run",
        cmd: {
          name,
          dir: rest[0],
          request: parseUuid(values.request, "--request"),
          keep: values.keep ?? false,
          commit,
        },
      };
    case "audio": {
      expectPositionals(0, 1, "como máximo un <guía|lugar>");
      const target = rest[0] === undefined ? null : parseSlug(rest[0], "El objetivo");
      const missing = values.missing ?? false;
      const request = values.request === undefined ? null : parseUuid(values.request, "--request");
      const forms = [target !== null, missing, request !== null].filter(Boolean).length;
      if (forms !== 1) {
        usage("audio exige exactamente una forma: <guía|lugar>, --missing o --request <id>");
      }
      const previewDir = values["preview-dir"] ?? null;
      if (previewDir !== null && (commit || request !== null)) {
        usage("--preview-dir es incompatible con --commit y con --request");
      }
      return {
        kind: "run",
        cmd: {
          name,
          target,
          missing,
          request,
          limit: parseLimit(values.limit, 20),
          force: values.force ?? false,
          previewDir,
          voice,
          device: parseDevice(values.device),
          commit,
        },
      };
    }
    case "run":
      expectPositionals(0, 0, "ningún argumento posicional");
      return {
        kind: "run",
        cmd: {
          name,
          limit: parseLimit(values.limit, 20),
          voice,
          device: parseDevice(values.device),
          commit,
        },
      };
  }
}
