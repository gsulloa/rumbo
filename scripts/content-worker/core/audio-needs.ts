import type { AudioVariant } from "../../../src/db/schema.ts";
import { countWords } from "../../../src/lib/content/common.ts";
import type { AudioJob, GuideAudioRow } from "./types.ts";

// Ritmo medido de Kokoro (docs/tts.md); mismo valor que TTS_WORDS_PER_SECOND en src/lib/site-stops.ts.
const WORDS_PER_SECOND = 2.9;

export function estimateSeconds(words: number): number {
  return Math.round(words / WORDS_PER_SECOND);
}

/**
 * Trabajos de audio pendientes de una guía. La variante `long` siempre se exige; la `short` solo en
 * guías generales con `scriptShort`. «Al día» = existe audio de la variante con
 * `contentVersion >= guía.contentVersion`.
 */
export function audioJobsFor(row: GuideAudioRow, opts: { force: boolean }): AudioJob[] {
  const candidates: { variant: AudioVariant; text: string }[] = [
    { variant: "long", text: row.scriptLong },
  ];
  if (row.stopPosition === null && row.scriptShort?.trim()) {
    candidates.push({ variant: "short", text: row.scriptShort });
  }
  const jobs: AudioJob[] = [];
  for (const c of candidates) {
    const audio = row.audios.find((a) => a.variant === c.variant) ?? null;
    if (!opts.force && audio && audio.contentVersion >= row.contentVersion) continue;
    jobs.push({
      guideId: row.guideId,
      guideSlug: row.guideSlug,
      placeSlug: row.placeSlug,
      title: row.title,
      variant: c.variant,
      text: c.text,
      words: countWords(c.text),
      contentVersion: row.contentVersion,
      contentHash: row.contentHash,
      existing: audio ? { sha256: audio.sha256, url: audio.url } : null,
    });
  }
  return jobs;
}
