import { makeTrackId, type AudioVariant, type Track } from "./player.ts";

export type GuideTrackInput = {
  guideId: string;
  guideTitle: string;
  placeName: string;
  variant: AudioVariant;
  url: string;
  durationSeconds: number;
  transcript: string;
};

export function guideTrack(i: GuideTrackInput): Track {
  return {
    id: makeTrackId(i.guideId, i.variant),
    title: i.guideTitle,
    subtitle: i.variant === "short" ? `${i.placeName} · Versión corta` : i.placeName,
    url: i.url,
    durationSeconds: i.durationSeconds,
    transcript: i.transcript,
  };
}

/** Inverso de makeTrackId: `${guideId}:${variant}` → guideId. */
export function trackGuideId(trackId: string): string {
  const i = trackId.lastIndexOf(":");
  return i === -1 ? trackId : trackId.slice(0, i);
}

export function formatAudioMinutes(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return `${new Intl.NumberFormat("es-CL").format(minutes)} min`;
}
