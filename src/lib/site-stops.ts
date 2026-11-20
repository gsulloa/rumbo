import { countWords } from "./content/common.ts";
import { guideTrack } from "./guide-track.ts";
import type { AudioVariant, Track } from "./player.ts";

/** Ritmo medido de Kokoro (docs/tts.md): palabras por segundo de audio. */
export const TTS_WORDS_PER_SECOND = 2.9;

export type SiteAudio = { variant: AudioVariant; url: string; durationSeconds: number };
export type SiteGuideLike = {
  id: string;
  language: string;
  title: string;
  scriptLong: string;
  scriptShort: string | null;
  /** NULL = guía general; >= 1 = punto interno (#53). */
  stopPosition: number | null;
  audios: SiteAudio[];
};

function lowestLanguage<G extends SiteGuideLike>(guides: readonly G[]): string | null {
  const langs = guides.map((g) => g.language).sort((a, b) => a.localeCompare(b));
  return langs[0] ?? null;
}

/** Separa la guía general (la del idioma pedido) de sus puntos internos, ordenados. */
export function splitSiteGuides<G extends SiteGuideLike>(
  guides: readonly G[],
  language = "es",
): { overview: G | null; stops: G[] } {
  const overviews = guides
    .filter((g) => g.stopPosition === null)
    .sort((a, b) => a.language.localeCompare(b.language));
  const overview = overviews.find((g) => g.language === language) ?? overviews[0] ?? null;

  const stopGuides = guides.filter((g) => g.stopPosition !== null);
  const wanted = overview?.language ?? language;
  const stopLanguage = stopGuides.some((g) => g.language === wanted)
    ? wanted
    : lowestLanguage(stopGuides);
  const stops = stopGuides
    .filter((g) => g.language === stopLanguage)
    .sort(
      (a, b) =>
        (a.stopPosition ?? 0) - (b.stopPosition ?? 0) || a.title.localeCompare(b.title, "es"),
    );
  return { overview, stops };
}

/** Duración del audio (long, si no short) o, sin audio, una estimación por palabras. */
export function stopDuration(g: SiteGuideLike): { seconds: number; estimated: boolean } {
  const audio =
    g.audios.find((a) => a.variant === "long") ?? g.audios.find((a) => a.variant === "short");
  if (audio) return { seconds: audio.durationSeconds, estimated: false };
  return {
    seconds: Math.max(60, Math.round(countWords(g.scriptLong) / TTS_WORDS_PER_SECOND)),
    estimated: true,
  };
}

/** Cola de la ficha: guía general y luego los puntos con audio, en orden. */
export function siteQueueTracks(
  placeName: string,
  overview: SiteGuideLike | null,
  stops: readonly SiteGuideLike[],
): Track[] {
  const tracks: Track[] = [];
  for (const g of [overview, ...stops]) {
    if (!g) continue;
    const audio =
      g.audios.find((a) => a.variant === "long") ?? g.audios.find((a) => a.variant === "short");
    if (!audio) continue;
    tracks.push(
      guideTrack({
        guideId: g.id,
        guideTitle: g.title,
        placeName,
        variant: audio.variant,
        url: audio.url,
        durationSeconds: audio.durationSeconds,
        transcript:
          audio.variant === "short" ? (g.scriptShort ?? g.scriptLong) : g.scriptLong,
      }),
    );
  }
  return tracks;
}
