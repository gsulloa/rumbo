import { parseArgs } from "node:util";
import { slugSchema } from "../../../src/lib/content/common.ts";
import { ImportError } from "./errors.ts";

export type CliArgs = {
  dir: string;
  only: string | null;
  commit: boolean;
  skipAudio: boolean;
  skipRoutes: boolean;
  force: boolean;
};

export type ParsedCli = { kind: "help" } | { kind: "run"; args: CliArgs };

export const HELP_TEXT = `Uso: pnpm content-import --dir <ruta> [opciones]

Importa lugares, audioguías y rutas curadas al catálogo común desde una carpeta (fuera del repo) a la base de datos (y los MP3 a Vercel Blob).
Por defecto es un dry-run: muestra el plan y no escribe nada.

Opciones:
  --dir <ruta>      Carpeta de contenido, fuera del repo (obligatorio)
  --only <slug>     Importa solo ese lugar, guía o ruta y sus dependencias
  --commit          Escribe en la base de datos y sube los audios
  --skip-audio      No lee ni sube MP3 (importa solo texto)
  --skip-routes     No importa rutas
  --force           Permite actualizar guías con contentVersion menor que la de la base
  -h, --help        Muestra esta ayuda

Códigos de salida:
  0  Correcto
  1  Contenido inválido, desactualizado (stale) o con conflictos
  2  Argumentos o configuración incorrectos (falta DATABASE_URL, BLOB_READ_WRITE_TOKEN, slug desconocido)
  4  Error al escribir (base de datos o Blob) durante --commit
`;

export function parseCli(argv: string[]): ParsedCli {
  if (argv.includes("--email") || argv.some((a) => a.startsWith("--email="))) {
    throw new ImportError(
      "usage",
      "--email ya no existe: el contenido va al catálogo común (ver docs/content-import.md)",
    );
  }
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: {
        dir: { type: "string" },
        only: { type: "string" },
        commit: { type: "boolean" },
        "skip-audio": { type: "boolean" },
        "skip-routes": { type: "boolean" },
        force: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    }));
  } catch (err) {
    throw new ImportError(
      "usage",
      `Argumentos inválidos: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (values.help) return { kind: "help" };

  if (!values.dir) {
    throw new ImportError(
      "usage",
      "Falta --dir <ruta>: carpeta de contenido fuera del repo (ver docs/content-import.md)",
    );
  }

  let only: string | null = null;
  if (values.only !== undefined) {
    const r = slugSchema.safeParse(values.only);
    if (!r.success) {
      throw new ImportError("usage", `--only '${values.only}' no es un slug válido (kebab-case)`);
    }
    only = r.data;
  }

  return {
    kind: "run",
    args: {
      dir: values.dir,
      only,
      commit: values.commit ?? false,
      skipAudio: values["skip-audio"] ?? false,
      skipRoutes: values["skip-routes"] ?? false,
      force: values.force ?? false,
    },
  };
}
