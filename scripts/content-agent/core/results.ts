import { lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { formatContentErrors, slugSchema } from "../../../src/lib/content/common.ts";
import { parseGuideContent } from "../../../src/lib/content/guide-content.ts";
import type { AgentUnit, PlaceAgentUnit } from "./units.ts";

export const GUIDE_FILE_REGEX = /^[a-z0-9]+(-[a-z0-9]+)*\.json$/;
const MAX_RESULTS_BYTES = 1024 * 1024;
const MAX_GUIDE_BYTES = 256 * 1024;

const unitIdSchema = z.string().regex(/^u[1-9][0-9]{0,2}$/);
const readySchema = z.strictObject({
  unitId: unitIdSchema,
  status: z.literal("ready"),
  files: z.array(z.string().max(90).regex(GUIDE_FILE_REGEX)).min(1).max(20),
});
const readyRouteSchema = z.strictObject({
  unitId: unitIdSchema,
  status: z.literal("ready"),
  route: slugSchema,
});
const failedSchema = z.strictObject({
  unitId: unitIdSchema,
  status: z.literal("failed"),
  reason: z.string().min(1).max(2000),
});
export const resultsFileSchema = z.strictObject({
  results: z.array(z.union([readySchema, readyRouteSchema, failedSchema])).max(50),
});
export type AgentResult =
  | z.infer<typeof readySchema>
  | z.infer<typeof readyRouteSchema>
  | z.infer<typeof failedSchema>;

type Check<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/**
 * Quita caracteres de control (incluidos \n y \t, que pasan a espacio), colapsa espacios, recorta
 * a 500 caracteres (con "…" si recorta). Vacío → "el agente no indicó motivo".
 */
export function sanitizeReason(raw: string): string {
  const clean = raw.replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim();
  if (clean === "") return "el agente no indicó motivo";
  const chars = Array.from(clean);
  return chars.length > 500 ? `${chars.slice(0, 499).join("")}…` : clean;
}

/** Lee y valida results.json (archivo regular, no symlink, ≤ 1 MiB). */
export async function readResults(
  file: string,
): Promise<Check<{ results: AgentResult[] }>> {
  let st;
  try {
    st = await lstat(file);
  } catch {
    return { ok: false, error: "el agente no escribió results.json" };
  }
  if (!st.isFile()) return { ok: false, error: "results.json no es un archivo regular" };
  if (st.size > MAX_RESULTS_BYTES) return { ok: false, error: "results.json supera 1 MiB" };
  let data: unknown;
  try {
    data = JSON.parse(await readFile(file, "utf8"));
  } catch {
    return { ok: false, error: "results.json no es JSON válido" };
  }
  const parsed = resultsFileSchema.safeParse(data);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .slice(0, 3)
      .map((i) => `${i.path.join(".") || "(raíz)"}: ${i.message}`)
      .join("; ");
    return { ok: false, error: `results.json inválido: ${detail}` };
  }
  return { ok: true, results: parsed.data.results };
}

/** Resuelve un nombre de results.json a una ruta segura dentro de guidesDir. */
export async function resolveGuideFile(
  guidesDir: string,
  name: string,
): Promise<Check<{ path: string }>> {
  if (!GUIDE_FILE_REGEX.test(name)) return { ok: false, error: `nombre de archivo inválido: ${name}` };
  try {
    const dirSt = await lstat(guidesDir);
    if (dirSt.isSymbolicLink() || !dirSt.isDirectory()) {
      return { ok: false, error: "guides/ no es un directorio real" };
    }
  } catch {
    return { ok: false, error: "no existe guides/" };
  }
  const file = path.join(guidesDir, name);
  let st;
  try {
    st = await lstat(file);
  } catch {
    return { ok: false, error: `no existe guides/${name}` };
  }
  if (st.isSymbolicLink() || !st.isFile()) {
    return { ok: false, error: `guides/${name} no es un archivo regular` };
  }
  if (st.size > MAX_GUIDE_BYTES) return { ok: false, error: `guides/${name} supera 256 KiB` };
  try {
    const [dirReal, guidesReal] = await Promise.all([
      realpath(path.dirname(file)),
      realpath(guidesDir),
    ]);
    if (dirReal !== guidesReal) return { ok: false, error: `guides/${name} está fuera de guides/` };
  } catch {
    return { ok: false, error: `no se pudo resolver guides/${name}` };
  }
  return { ok: true, path: file };
}

/** JSON.parse + parseGuideContent de cada archivo y chequeo de lugar y tipo. */
export async function checkGuideFiles(unit: AgentUnit, paths: string[]): Promise<Check> {
  if (unit.kind === "route") {
    return { ok: false, error: "una unidad route no usa archivos de guía" };
  }
  return checkPlaceGuideFiles(unit, paths);
}

async function checkPlaceGuideFiles(unit: PlaceAgentUnit, paths: string[]): Promise<Check> {
  if (unit.kind !== "stops" && paths.length !== 1) {
    return { ok: false, error: "se esperaba exactamente 1 guía general" };
  }
  for (const p of paths) {
    const name = path.basename(p);
    let data: unknown;
    try {
      data = JSON.parse(await readFile(p, "utf8"));
    } catch {
      return { ok: false, error: `${name} no es JSON válido` };
    }
    const parsed = parseGuideContent(data, name);
    if (!parsed.ok) return { ok: false, error: formatContentErrors(parsed.errors) };
    const g = parsed.value;
    if (g.placeSlug !== unit.placeSlug) {
      return { ok: false, error: `${name}: placeSlug ${g.placeSlug} no es ${unit.placeSlug}` };
    }
    if (unit.kind === "stops" && g.stop === undefined) {
      return { ok: false, error: `${name}: una solicitud stops solo admite puntos internos` };
    }
    if (unit.kind !== "stops" && g.stop !== undefined) {
      return { ok: false, error: `${name}: se esperaba la guía general, no un punto interno` };
    }
  }
  return { ok: true };
}

export type UnitPlan =
  | { unit: AgentUnit; action: "apply"; names: string[] }
  | { unit: AgentUnit; action: "apply-route"; routeSlug: string }
  | { unit: AgentUnit; action: "fail"; reason: string };

/** Pura: decide qué hacer con cada unidad a partir de results.json (o su ausencia). */
export function planOutcomes(
  units: AgentUnit[],
  results: AgentResult[] | null,
  fallback: string,
): { plans: UnitPlan[]; ignored: string[] } {
  const known = new Set(units.map((u) => u.unitId));
  const byUnit = new Map<string, AgentResult[]>();
  const ignored: string[] = [];
  for (const r of results ?? []) {
    if (!known.has(r.unitId)) {
      ignored.push(r.unitId);
      continue;
    }
    byUnit.set(r.unitId, [...(byUnit.get(r.unitId) ?? []), r]);
  }
  const fileCount = new Map<string, number>();
  for (const [, rs] of byUnit) {
    const only = rs.length === 1 ? rs[0] : null;
    if (only && only.status === "ready" && "files" in only) {
      for (const f of new Set(only.files)) fileCount.set(f, (fileCount.get(f) ?? 0) + 1);
    }
  }
  const plans = units.map((unit): UnitPlan => {
    const rs = byUnit.get(unit.unitId);
    if (!rs) return { unit, action: "fail", reason: sanitizeReason(fallback) };
    if (rs.length > 1) {
      return { unit, action: "fail", reason: "resultado duplicado para la unidad" };
    }
    const r = rs[0];
    if (r.status === "failed") {
      return { unit, action: "fail", reason: sanitizeReason(r.reason) };
    }
    if (unit.kind === "route") {
      if ("route" in r) return { unit, action: "apply-route", routeSlug: r.route };
      return {
        unit,
        action: "fail",
        reason: "resultado incompatible: una unidad route devuelve `route`, no `files`",
      };
    }
    if ("route" in r) {
      return { unit, action: "fail", reason: "resultado incompatible con el tipo de unidad" };
    }
    if (r.files.some((f) => (fileCount.get(f) ?? 0) > 1)) {
      return { unit, action: "fail", reason: "archivo repetido entre unidades" };
    }
    if (new Set(r.files).size !== r.files.length) {
      return { unit, action: "fail", reason: "archivo repetido en la unidad" };
    }
    return { unit, action: "apply", names: r.files };
  });
  return { plans, ignored };
}
