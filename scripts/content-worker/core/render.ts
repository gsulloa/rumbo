import type { ApplyStep } from "./apply.ts";
import type { AudioOutcome, AudioPlanEntry } from "./audio-run.ts";
import { estimateSeconds } from "./audio-needs.ts";
import type { RoutePlan } from "./route-apply.ts";

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function table(rows: string[][]): string[] {
  const widths = rows[0].map((_, c) => Math.max(...rows.map((r) => r[c].length)));
  return rows.map((r) => r.map((cell, c) => cell.padEnd(widths[c])).join("  ").trimEnd());
}

function mmss(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function renderApplyPlan(steps: ApplyStep[]): string {
  const rows: string[][] = [["archivo", "slug", "acción", "cambios", "nota"]];
  for (const s of steps) {
    rows.push([
      s.file.split("/").pop() ?? s.file,
      s.slug,
      s.forced ? "update (forzado)" : s.action,
      s.changed.length > 0 ? truncate(s.changed.join(", "), 50) : "—",
      s.error ? truncate(s.error, 80) : "—",
    ]);
  }
  const by = new Map<string, number>();
  for (const s of steps) by.set(s.action, (by.get(s.action) ?? 0) + 1);
  const totals = [...by].map(([a, n]) => `${n} ${a}`).join(" · ");
  return [...table(rows), "", `Guías: ${totals || "—"}`].join("\n");
}

export function renderRoutePlan(plan: RoutePlan): string {
  const rows: string[][] = [["#", "parada", "estado"]];
  plan.stops.forEach((s, i) => {
    rows.push([
      String(i + 1),
      s.slug,
      s.isNew ? "nuevo" : s.hasGuide ? "catálogo" : "catálogo sin guía",
    ]);
  });
  const lines = [...table(rows), ""];
  if (plan.ok) {
    lines.push(
      `Ruta: ${plan.route.slug} · ${plan.stops.length} paradas · ${plan.newPlaces.length} lugares nuevos`,
    );
  } else {
    lines.push(`Ruta con errores · ${plan.stops.length} paradas resueltas`, "Errores:");
    for (const e of plan.errors) lines.push(`  - ${e}`);
  }
  return lines.join("\n");
}

export function renderAudioPlan(entries: AudioPlanEntry[]): string {
  const rows: string[][] = [["guía", "variante", "palabras", "≈ duración", "solicitud"]];
  let seconds = 0;
  for (const { job, requestIds } of entries) {
    const est = estimateSeconds(job.words);
    seconds += est;
    rows.push([
      job.guideSlug,
      job.variant,
      String(job.words),
      mmss(est),
      requestIds.length > 0 ? requestIds.map((id) => id.slice(0, 8)).join(",") : "—",
    ]);
  }
  return [
    ...table(rows),
    "",
    `${entries.length} audio(s) · ≈ ${Math.round(seconds / 60)} min de audio`,
  ].join("\n");
}

export function renderAudioOutcomes(outcomes: AudioOutcome[]): string {
  const rows: string[][] = [["guía", "variante", "resultado", "detalle"]];
  for (const o of outcomes) {
    rows.push([o.guideSlug, o.variant, o.result, o.detail ? truncate(o.detail, 90) : "—"]);
  }
  const by = new Map<string, number>();
  for (const o of outcomes) by.set(o.result, (by.get(o.result) ?? 0) + 1);
  const totals = [...by].map(([r, n]) => `${n} ${r}`).join(" · ");
  return [...table(rows), "", `Audios: ${totals || "—"}`].join("\n");
}
