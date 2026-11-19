"use client";

import { CircleCheck, Headphones } from "lucide-react";
import { AudioGuidePlayer } from "@/components/audio/audio-guide-player";
import { usePlayer } from "@/components/audio/player-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useAudioCached } from "@/components/offline/use-audio-cached";
import { formatAudioMinutes, guideTrack } from "@/lib/guide-track";
import type { AudioVariant } from "@/lib/player";
import type { GuideAudioInfo } from "@/server/guides";

export function PlaceGuidePlayer({
  guideId,
  guideTitle,
  placeName,
  audios,
  scriptLong,
  scriptShort,
}: {
  guideId: string;
  guideTitle: string;
  placeName: string;
  audios: GuideAudioInfo[];
  scriptLong: string;
  scriptShort: string | null;
}) {
  const { track, load } = usePlayer();
  const isThisGuide = track?.id.startsWith(`${guideId}:`) ?? false;
  const long = audios.find((a) => a.variant === "long");
  const short = audios.find((a) => a.variant === "short");
  const cachedOffline = useAudioCached(
    [long?.url, short?.url].filter((u): u is string => Boolean(u)),
  );

  if (!long && !short) {
    return (
      <Card>
        <CardContent className="text-sm text-muted-foreground">
          El audio de esta guía todavía no está disponible.
        </CardContent>
      </Card>
    );
  }

  const play = (audio: GuideAudioInfo, variant: AudioVariant) =>
    load(
      guideTrack({
        guideId,
        guideTitle,
        placeName,
        variant,
        url: audio.url,
        durationSeconds: audio.durationSeconds,
        transcript: variant === "short" ? (scriptShort ?? scriptLong) : scriptLong,
      }),
      { autoplay: true },
    );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {long ? (
          <Button size="lg" className="min-h-12" onClick={() => play(long, "long")}>
            <Headphones />
            Escuchar · {formatAudioMinutes(long.durationSeconds)}
          </Button>
        ) : null}
        {short ? (
          <Button
            size="lg"
            variant={long ? "outline" : "default"}
            className="min-h-12"
            onClick={() => play(short, "short")}
          >
            Versión corta · {formatAudioMinutes(short.durationSeconds)}
          </Button>
        ) : null}
      </div>
      {cachedOffline ? (
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <CircleCheck className="size-3.5" aria-hidden />
          Disponible sin conexión
        </p>
      ) : null}
      {isThisGuide ? <AudioGuidePlayer /> : null}
    </div>
  );
}
