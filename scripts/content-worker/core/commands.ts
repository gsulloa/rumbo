// Implementación de los subcomandos. Cada uno devuelve su código de salida.
import { rm } from "node:fs/promises";
import { routeNestingErrorMessage } from "../../../src/db/route-nesting.ts";
import { formatContentErrors } from "../../../src/lib/content/common.ts";
import { connectScriptDb, type ScriptDb } from "../../content-import/core/db.ts";
import { errorText } from "../../content-import/core/errors.ts";
import { findUserIdByEmail, loadSnapshot } from "../../content-import/core/repo.ts";
import type { WorkerCommand } from "./args.ts";
import { commitGuideApply } from "./apply-commit.ts";
import { planGuideApply, readGuideFiles } from "./apply.ts";
import { generateAndStore, type AudioPlanEntry, type Uploader } from "./audio-run.ts";
import { audioJobsFor } from "./audio-needs.ts";
import { assertOutsideRepo } from "./workdir.ts";
import { renderApplyPlan, renderAudioOutcomes, renderAudioPlan } from "./render.ts";
import {
  claimRequest,
  completeRequest,
  failRequest,
  getPlaceForShow,
  getRequest,
  listGuideAudioRows,
  listGuidesNeedingAudio,
  listOpenRequests,
  listPlacesWithoutGuide,
  loadStats,
} from "./repo.ts";

export type WorkerContext = {
  url: string;
  workDir: string;
  repoRoot: string;
  blobToken: string | null;
  /** Salida informativa (stdout, salvo en los comandos que imprimen JSON). */
  log: (line: string) => void;
  /** Subida a Blob; por defecto @vercel/blob. Inyectable solo desde pruebas. */
  upload?: Uploader;
};

type Command<N extends WorkerCommand["name"]> = Extract<WorkerCommand, { name: N }>;

const NO_USER = (email: string) =>
  `Error: no existe un usuario con el email ${email}. Inicia sesión una vez en la app.`;

/** Abre una conexión corta, resuelve el usuario y la cierra al terminar. */
async function withUser<T>(
  ctx: WorkerContext,
  email: string,
  fn: (db: ScriptDb, userId: string) => Promise<T>,
): Promise<T | number> {
  const { db, close } = connectScriptDb(ctx.url);
  try {
    const userId = await findUserIdByEmail(db, email);
    if (!userId) {
      console.error(NO_USER(email));
      return 3;
    }
    return await fn(db, userId);
  } finally {
    await close();
  }
}

const printJson = (value: unknown) => console.log(JSON.stringify(value, null, 2));

export async function runQueue(ctx: WorkerContext, cmd: Command<"queue">): Promise<number> {
  return withUser(ctx, cmd.email, async (db, userId) => {
    const limit = cmd.count ? 200 : cmd.limit;
    const requests = await listOpenRequests(db, userId, { limit });
    const placesWithoutGuide = cmd.backfill
      ? await listPlacesWithoutGuide(db, userId, { limit })
      : [];
    const guidesNeedingAudio = cmd.backfill
      ? (await listGuidesNeedingAudio(db, userId, { limit })).map((g) => ({
          slug: g.guideSlug,
          placeSlug: g.placeSlug,
          title: g.title,
          stopPosition: g.stopPosition,
          contentVersion: g.contentVersion,
          missing: g.missing,
        }))
      : [];

    if (cmd.count === "text") {
      const n = requests.filter((r) => r.kind !== "audio").length + placesWithoutGuide.length;
      console.log(String(n));
      return 0;
    }
    if (cmd.count === "audio") {
      const n = requests.filter((r) => r.kind === "audio").length + guidesNeedingAudio.length;
      console.log(String(n));
      return 0;
    }
    printJson({
      generatedAt: new Date().toISOString(),
      requests,
      gaps: cmd.backfill ? { placesWithoutGuide, guidesNeedingAudio } : null,
    });
    return 0;
  });
}

export async function runShow(ctx: WorkerContext, cmd: Command<"show">): Promise<number> {
  return withUser(ctx, cmd.email, async (db, userId) => {
    const place = await getPlaceForShow(db, userId, cmd.place);
    if (!place) {
      console.error(`Error: No existe el lugar '${cmd.place}'`);
      return 2;
    }
    printJson(place);
    return 0;
  });
}

export async function runStats(ctx: WorkerContext, cmd: Command<"stats">): Promise<number> {
  return withUser(ctx, cmd.email, async (db, userId) => {
    printJson(await loadStats(db, userId));
    return 0;
  });
}

export async function runTransition(
  ctx: WorkerContext,
  cmd: Command<"claim" | "done" | "fail">,
): Promise<number> {
  return withUser(ctx, cmd.email, async (db, userId) => {
    const req = await getRequest(db, userId, cmd.id);
    if (!req) {
      console.error(`Error: No existe la solicitud ${cmd.id}`);
      return 2;
    }
    const label =
      cmd.name === "claim" ? "in_progress" : cmd.name === "done" ? "done" : "failed";
    if (!cmd.commit) {
      ctx.log(`Se marcaría ${cmd.id} (${req.kind}, ${req.place.slug}, ${req.status}) como ${label}.`);
      return 0;
    }
    const reason = cmd.name === "fail" ? cmd.reason : "";
    const ok = await db.transaction((tx) => {
      if (cmd.name === "claim") return claimRequest(tx, userId, cmd.id);
      if (cmd.name === "done") return completeRequest(tx, userId, cmd.id);
      return failRequest(tx, userId, cmd.id, reason);
    });
    if (!ok) {
      console.error(`Error: La solicitud está en estado ${req.status}`);
      return 1;
    }
    ctx.log(`Solicitud ${cmd.id} marcada como ${label}.`);
    return 0;
  });
}

export async function runApplyGuide(
  ctx: WorkerContext,
  cmd: Command<"apply-guide">,
): Promise<number> {
  const read = await readGuideFiles(cmd.files, ctx.repoRoot);
  if (!read.ok) {
    console.error(formatContentErrors(read.errors));
    return 1;
  }
  const { inputs } = read;
  return withUser(ctx, cmd.email, async (db, userId) => {
    const snapshot = await loadSnapshot(db, userId);

    if (cmd.request) {
      const req = await getRequest(db, userId, cmd.request);
      const problem = (() => {
        if (!req) return `No existe la solicitud ${cmd.request}`;
        if (req.status !== "pending" && req.status !== "in_progress") {
          return `La solicitud está en estado ${req.status}`;
        }
        if (req.kind === "audio") return "La solicitud es de audio; usa `audio --request`";
        if (inputs.some((i) => i.guide.placeSlug !== req.place.slug)) {
          return `Todas las guías deben ser del lugar '${req.place.slug}' de la solicitud`;
        }
        if (req.kind === "stops" && inputs.some((i) => i.guide.stop === undefined)) {
          return "Una solicitud stops solo acepta puntos internos (con `stop`)";
        }
        if (req.kind === "guide") {
          const overviews = inputs.filter((i) => i.guide.stop === undefined).length;
          if (overviews !== 1 || inputs.length !== 1) {
            return "Una solicitud guide exige exactamente una guía general (sin `stop`)";
          }
        }
        return null;
      })();
      if (problem) {
        console.error(`Error: ${problem}`);
        return 1;
      }
    }

    const { steps, blocking } = planGuideApply(inputs, snapshot, { force: cmd.force });
    ctx.log(renderApplyPlan(steps));
    if (blocking) return 1;
    if (!cmd.commit) return 0;

    let result;
    try {
      result = await commitGuideApply(db, userId, steps, cmd.request);
    } catch (err) {
      console.error(`Error al escribir: ${routeNestingErrorMessage(err) ?? errorText(err)}`);
      return 4;
    }
    ctx.log(`Aplicado: ${result.created} creadas · ${result.updated} actualizadas.`);
    if (cmd.request && !result.requestClosed) {
      ctx.log("Aviso: la solicitud no estaba abierta; no se cambió su estado.");
    }
    if (!cmd.keep) {
      for (const s of steps) await rm(s.file, { force: true });
    }
    const placeSlugs = [...new Set(inputs.map((i) => i.guide.placeSlug))];
    for (const slug of placeSlugs) {
      ctx.log(`Siguiente paso: pnpm content-worker audio ${slug} --commit`);
    }
    return 0;
  });
}

/** Pasos comunes de `audio` y `run` desde que hay `entries`; la conexión ya está cerrada. */
async function executeAudio(
  ctx: WorkerContext,
  entries: AudioPlanEntry[],
  opts: {
    commit: boolean;
    previewDir: string | null;
    voice: string;
    device: "cpu" | "mps";
    userId: string;
  },
): Promise<number> {
  if (!opts.commit && !opts.previewDir) {
    ctx.log(renderAudioPlan(entries));
    return 0;
  }
  let result: Awaited<ReturnType<typeof generateAndStore>>;
  try {
    result = await generateAndStore({
      url: ctx.url,
      userId: opts.userId,
      entries,
      workDir: ctx.workDir,
      previewDir: opts.previewDir,
      voice: opts.voice,
      device: opts.device,
      blobToken: ctx.blobToken,
      log: ctx.log,
      upload: ctx.upload,
    });
  } catch (err) {
    // Kokoro no arrancó (p. ej. falta `uv`): las solicitudes ya reclamadas no deben quedar in_progress.
    const reason = errorText(err);
    console.error(`Error: ${reason}`);
    const requestIds = [...new Set(entries.flatMap((e) => e.requestIds))];
    if (opts.commit && requestIds.length > 0) {
      const { db, close } = connectScriptDb(ctx.url);
      try {
        await db.transaction(async (tx) => {
          for (const id of requestIds) await failRequest(tx, opts.userId, id, reason);
        });
      } catch (e) {
        ctx.log(`No se pudo marcar la solicitud como failed: ${errorText(e)}`);
      } finally {
        await close();
      }
    }
    return 5;
  }
  const { outcomes, failedTts, failedWrite } = result;
  ctx.log(renderAudioOutcomes(outcomes));
  if (failedWrite) return 4;
  if (failedTts) return 5;
  return 0;
}

const MISSING_TOKEN = "Falta BLOB_READ_WRITE_TOKEN (vercel env pull .env.local)";

export async function runAudio(ctx: WorkerContext, cmd: Command<"audio">): Promise<number> {
  if (cmd.previewDir) {
    try {
      assertOutsideRepo(cmd.previewDir, ctx.repoRoot);
    } catch {
      console.error(`Error: --preview-dir debe estar fuera del repo: ${cmd.previewDir}`);
      return 2;
    }
  }
  type Prepared = { entries: AudioPlanEntry[]; userId: string };
  const prepared = await withUser<Prepared | number>(ctx, cmd.email, async (db, userId) => {
    let rows;
    let requestId: string | null = null;
    if (cmd.request) {
      const req = await getRequest(db, userId, cmd.request);
      if (!req) {
        console.error(`Error: No existe la solicitud ${cmd.request}`);
        return 2;
      }
      if (req.kind !== "audio" || !req.guideId) {
        console.error("Error: La solicitud no es de audio");
        return 1;
      }
      if (req.status !== "pending" && req.status !== "in_progress") {
        console.error(`Error: La solicitud está en estado ${req.status}`);
        return 1;
      }
      requestId = req.id;
      rows = await listGuideAudioRows(db, userId, { guideIds: [req.guideId] });
    } else if (cmd.target) {
      rows = await listGuideAudioRows(db, userId, { guideSlug: cmd.target });
      if (rows.length === 0) rows = await listGuideAudioRows(db, userId, { placeSlug: cmd.target });
      if (rows.length === 0) {
        console.error(`Error: No existe la guía o el lugar '${cmd.target}'`);
        return 2;
      }
    } else {
      rows = cmd.missing && !cmd.force
        ? await listGuideAudioRows(db, userId, { needingAudio: true, limit: cmd.limit })
        : await listGuideAudioRows(db, userId, {});
    }

    const withJobs = rows
      .map((row) => audioJobsFor(row, { force: cmd.force }))
      .filter((jobs) => jobs.length > 0);
    const limited = cmd.missing ? withJobs.slice(0, cmd.limit) : withJobs;
    const entries: AudioPlanEntry[] = limited
      .flat()
      .map((job) => ({ job, requestIds: requestId ? [requestId] : [] }));

    if (entries.length > 0 && cmd.commit && !ctx.blobToken) {
      console.error(`Error: ${MISSING_TOKEN}`);
      return 2;
    }
    if (cmd.commit && requestId) {
      const claimed = await db.transaction((tx) => claimRequest(tx, userId, requestId!));
      if (!claimed) {
        const again = await getRequest(db, userId, requestId);
        console.error(`Error: La solicitud está en estado ${again?.status ?? "desconocido"}`);
        return 1;
      }
    }
    if (entries.length === 0) {
      ctx.log("Nada que generar: el audio está al día");
      if (cmd.commit && requestId) {
        await db.transaction((tx) => completeRequest(tx, userId, requestId!));
      }
      return 0;
    }
    return { entries, userId };
  });
  if (typeof prepared === "number") return prepared;
  if (!prepared.entries.length) return 0;
  return executeAudio(ctx, prepared.entries, {
    commit: cmd.commit,
    previewDir: cmd.previewDir,
    voice: cmd.voice,
    device: cmd.device,
    userId: prepared.userId,
  });
}

export async function runRun(ctx: WorkerContext, cmd: Command<"run">): Promise<number> {
  type Prepared = { entries: AudioPlanEntry[]; pendingText: number; userId: string };
  const prepared = await withUser<Prepared | number>(ctx, cmd.email, async (db, userId) => {
    const reqs = await listOpenRequests(db, userId, { limit: cmd.limit, kinds: ["audio"] });
    const textRequests = await listOpenRequests(db, userId, {
      limit: 200,
      kinds: ["guide", "stops"],
    });
    const guideIds = reqs.map((r) => r.guideId).filter((g): g is string => g !== null);
    const rows = await listGuideAudioRows(db, userId, { guideIds });
    const jobsByGuide = new Map(rows.map((r) => [r.guideId, audioJobsFor(r, { force: false })]));

    const withWork = reqs.filter((r) => (jobsByGuide.get(r.guideId ?? "")?.length ?? 0) > 0);
    if (cmd.commit && withWork.length > 0 && !ctx.blobToken) {
      console.error(`Error: ${MISSING_TOKEN}`);
      return 2;
    }

    let active = reqs;
    if (cmd.commit) {
      active = [];
      for (const r of reqs) {
        if (await db.transaction((tx) => claimRequest(tx, userId, r.id))) active.push(r);
      }
    }
    const entries: AudioPlanEntry[] = [];
    for (const r of active) {
      const jobs = jobsByGuide.get(r.guideId ?? "") ?? [];
      if (jobs.length === 0) {
        if (cmd.commit) await db.transaction((tx) => completeRequest(tx, userId, r.id));
        continue;
      }
      for (const job of jobs) entries.push({ job, requestIds: [r.id] });
    }
    return { entries, pendingText: textRequests.length, userId };
  });
  if (typeof prepared === "number") return prepared;

  let code = 0;
  if (prepared.entries.length === 0) {
    ctx.log("Nada que generar: el audio está al día");
  } else {
    code = await executeAudio(ctx, prepared.entries, {
      commit: cmd.commit,
      previewDir: null,
      voice: cmd.voice,
      device: cmd.device,
      userId: prepared.userId,
    });
  }
  if (prepared.pendingText > 0) {
    ctx.log(
      `${prepared.pendingText} solicitud(es) de guía/puntos requieren al agente de contenido.`,
    );
  }
  return code;
}
