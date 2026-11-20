import { rm, stat } from "node:fs/promises";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { guides, type AudioVariant } from "../../../src/db/schema.ts";
import {
  audioDurationSeconds,
  blobPathname,
  sha256File,
  uploadAudio,
} from "../../content-import/core/audio.ts";
import { connectScriptDb } from "../../content-import/core/db.ts";
import { ImportError, errorText } from "../../content-import/core/errors.ts";
import { upsertGuideAudio } from "../../content-import/core/repo.ts";
import { completeRequest, failRequest } from "./repo.ts";
import { runKokoro, type TtsItem } from "./tts.ts";
import type { AudioJob } from "./types.ts";

export type AudioPlanEntry = { job: AudioJob; requestIds: string[] };
export type AudioOutcome = {
  guideSlug: string;
  variant: AudioVariant;
  result: "uploaded" | "reused" | "preview" | "tts-error" | "write-error";
  detail?: string;
};
/** Sube un MP3 y devuelve su URL pública. Inyectable para probar sin Vercel Blob real. */
export type Uploader = (
  file: string,
  pathname: string,
  token: string,
) => Promise<{ url: string }>;

type Stored = {
  entry: AudioPlanEntry;
  url: string;
  sha256: string;
  bytes: number;
  durationSeconds: number;
  result: "uploaded" | "reused";
};

export async function generateAndStore(params: {
  url: string;
  userId: string;
  entries: AudioPlanEntry[];
  workDir: string;
  previewDir: string | null;
  voice: string;
  device: "cpu" | "mps";
  blobToken: string | null;
  log: (line: string) => void;
  upload?: Uploader;
}): Promise<{ outcomes: AudioOutcome[]; failedTts: boolean; failedWrite: boolean }> {
  const { entries, previewDir, log } = params;
  const upload = params.upload ?? uploadAudio;
  const runId = new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = previewDir ? path.resolve(previewDir) : path.join(params.workDir, "tts", runId);
  const outcomes: AudioOutcome[] = [];
  const key = (e: AudioPlanEntry) => `${e.job.guideSlug}/${e.job.variant}`;
  const outFile = (e: AudioPlanEntry) => path.join(outDir, e.job.guideSlug, `${e.job.variant}.mp3`);

  try {
    const items: TtsItem[] = entries.map((e) => ({
      id: key(e),
      title: `${e.job.title} (${e.job.variant})`,
      text: e.job.text,
      out: outFile(e),
    }));
    const results = await runKokoro(items, {
      scratchDir: outDir,
      voice: params.voice,
      device: params.device,
      log,
    });
    const byId = new Map(results.map((r) => [r.id, r]));

    const stored: Stored[] = [];
    for (const e of entries) {
      const r = byId.get(key(e));
      if (!r || r.status !== "generated") {
        outcomes.push({
          guideSlug: e.job.guideSlug,
          variant: e.job.variant,
          result: "tts-error",
          detail: r?.error ?? "Kokoro no devolvió resultado",
        });
        continue;
      }
      if (previewDir) {
        outcomes.push({
          guideSlug: e.job.guideSlug,
          variant: e.job.variant,
          result: "preview",
          detail: outFile(e),
        });
        continue;
      }
      try {
        const file = outFile(e);
        const sha256 = await sha256File(file);
        const bytes = (await stat(file)).size;
        const durationSeconds = await audioDurationSeconds(file);
        if (e.job.existing?.sha256 === sha256) {
          stored.push({ entry: e, url: e.job.existing.url, sha256, bytes, durationSeconds, result: "reused" });
        } else {
          if (!params.blobToken) throw new ImportError("config", "Falta BLOB_READ_WRITE_TOKEN");
          const { url } = await upload(
            file,
            blobPathname(e.job.guideSlug, e.job.variant, sha256),
            params.blobToken,
          );
          stored.push({ entry: e, url, sha256, bytes, durationSeconds, result: "uploaded" });
        }
      } catch (err) {
        outcomes.push({
          guideSlug: e.job.guideSlug,
          variant: e.job.variant,
          result: "write-error",
          detail: errorText(err),
        });
      }
    }

    if (!previewDir) await registerAudios(params, entries, stored, outcomes);
  } finally {
    if (!previewDir) await rm(outDir, { recursive: true, force: true });
  }

  return {
    outcomes,
    failedTts: outcomes.some((o) => o.result === "tts-error"),
    failedWrite: outcomes.some((o) => o.result === "write-error"),
  };
}

/** Conexión nueva (la anterior se cerró mientras corría Kokoro): una transacción por guía. */
async function registerAudios(
  params: { url: string; userId: string; log: (line: string) => void },
  entries: AudioPlanEntry[],
  stored: Stored[],
  outcomes: AudioOutcome[],
): Promise<void> {
  const { userId } = params;
  const guideIds = [...new Set(entries.map((e) => e.job.guideId))];
  const { db, close } = connectScriptDb(params.url);
  try {
    for (const guideId of guideIds) {
      const group = entries.filter((e) => e.job.guideId === guideId);
      const first = group[0].job;
      const ok = stored.filter((s) => s.entry.job.guideId === guideId);
      const requestIds = [...new Set(group.flatMap((e) => e.requestIds))];
      const failures: string[] = [];

      try {
        await db.transaction(async (tx) => {
          const locked = await tx
            .select({ id: guides.id })
            .from(guides)
            .where(
              and(
                eq(guides.id, guideId),
                eq(guides.userId, userId),
                eq(guides.contentHash, first.contentHash),
              ),
            )
            .for("update");
          if (locked.length === 0) {
            throw new ImportError(
              "write",
              `La guía ${first.guideSlug} cambió mientras se generaba el audio; vuelve a ejecutar`,
            );
          }
          for (const s of ok) {
            await upsertGuideAudio(tx, guideId, {
              variant: s.entry.job.variant,
              url: s.url,
              durationSeconds: s.durationSeconds,
              bytes: s.bytes,
              sha256: s.sha256,
              contentVersion: s.entry.job.contentVersion,
            });
          }
          const allOk = ok.length === group.length;
          if (allOk) {
            for (const id of requestIds) await completeRequest(tx, userId, id);
          }
        });
        for (const s of ok) {
          outcomes.push({
            guideSlug: s.entry.job.guideSlug,
            variant: s.entry.job.variant,
            result: s.result,
          });
        }
      } catch (err) {
        const detail = errorText(err);
        for (const s of ok) {
          outcomes.push({
            guideSlug: s.entry.job.guideSlug,
            variant: s.entry.job.variant,
            result: "write-error",
            detail,
          });
        }
      }

      // Variantes que ya fallaron antes (TTS o subida).
      for (const e of group) {
        const prior = outcomes.find(
          (o) =>
            o.guideSlug === e.job.guideSlug &&
            o.variant === e.job.variant &&
            (o.result === "tts-error" || o.result === "write-error"),
        );
        if (prior) failures.push(`${e.job.variant}: ${prior.detail ?? prior.result}`);
      }

      if (failures.length > 0) {
        const reason = failures.join("; ");
        try {
          await db.transaction(async (tx) => {
            for (const id of requestIds) await failRequest(tx, userId, id, reason);
          });
        } catch (err) {
          params.log(`No se pudo marcar la solicitud como failed: ${errorText(err)}`);
        }
      }
    }
  } finally {
    await close();
  }
}
