import { formatContentErrors, type ContentError } from "../../../src/lib/content/common.ts";
import type { CommitSummary } from "./commit.ts";
import type { AudioStep, ImportPlan } from "./types.ts";

export function renderErrors(errors: ContentError[]): string {
  return [
    "Contenido inválido:",
    formatContentErrors(errors),
    `${errors.length} ${errors.length === 1 ? "error" : "errores"}. No se escribió nada.`,
  ].join("\n");
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function audioCell(steps: AudioStep[], skipAudio: boolean): string {
  if (skipAudio) return "omitido";
  if (steps.length === 0) return "—";
  return steps.map((s) => `${s.variant}:${s.action}`).join(" ");
}

function table(rows: string[][]): string[] {
  const widths = rows[0].map((_, c) => Math.max(...rows.map((r) => r[c].length)));
  return rows.map((r) => r.map((cell, c) => cell.padEnd(widths[c])).join("  ").trimEnd());
}

function counts(label: string, steps: { action: string }[]): string {
  const by = new Map<string, number>();
  for (const s of steps) by.set(s.action, (by.get(s.action) ?? 0) + 1);
  const parts = [...by].map(([action, n]) => `${n} ${action}`);
  return `${label}: ${parts.length > 0 ? parts.join(" · ") : "—"}`;
}

export function renderPlan(
  plan: ImportPlan,
  opts: { commit: boolean; skipAudio: boolean },
): string {
  const rows: string[][] = [["tipo", "slug", "acción", "cambios", "audio"]];
  const detail = (s: { action: string; changed: string[]; error: string | null }) => {
    if (s.action === "invalid" || s.action === "stale") return truncate(s.error ?? "", 80);
    if (s.action === "create") return "—";
    if (s.changed.length === 0) return "—";
    return truncate(s.changed.join(", "), 60);
  };
  for (const s of plan.places) rows.push(["lugar", s.slug, s.action, detail(s), "—"]);
  for (const s of plan.guides) {
    rows.push(["guía", s.slug, s.forced ? "update (forzado)" : s.action, detail(s), audioCell(s.audio, opts.skipAudio)]);
  }
  for (const s of plan.routes) rows.push(["ruta", s.slug, s.action, detail(s), "—"]);

  const lines = table(rows);
  const uploads = plan.guides.flatMap((g) => g.audio).filter((a) => a.action === "upload").length;
  const missing = plan.guides.flatMap((g) => g.audio).filter((a) => a.action === "missing").length;

  lines.push(
    "",
    counts("Lugares", plan.places),
    counts("Guías", plan.guides),
    counts("Rutas", plan.routes),
    `Audios: ${uploads} por subir${missing > 0 ? ` · ${missing} sin archivo (missing)` : ""}`,
  );

  const o = plan.orphans;
  if (o && (o.places.length > 0 || o.guides.length > 0 || o.routes.length > 0)) {
    lines.push("", "En la DB y no en content/ (no se borran):");
    if (o.places.length > 0) lines.push(`  lugares: ${o.places.join(", ")}`);
    if (o.guides.length > 0) lines.push(`  guías: ${o.guides.join(", ")}`);
    if (o.routes.length > 0) lines.push(`  rutas: ${o.routes.join(", ")}`);
  }

  lines.push("");
  if (plan.blocking) lines.push("Hay recursos inválidos o desactualizados: no se escribió nada.");
  else if (!opts.commit) lines.push("Dry-run: no se escribió nada. Usa --commit para escribir.");
  return lines.join("\n");
}

export function renderSummary(r: CommitSummary): string {
  const lines = [
    `Escritos: ${r.places} lugares · ${r.guides} guías · ${r.routes} rutas`,
    `Audios: ${r.uploads} subidos · ${r.reused} reutilizados`,
  ];
  if (r.failed) {
    lines.push(
      `Falló al escribir ${r.failed.kind} '${r.failed.slug}': ${r.failed.message}`,
      "Los recursos anteriores quedaron guardados; vuelve a ejecutar para continuar (es idempotente).",
    );
  }
  return lines.join("\n");
}
