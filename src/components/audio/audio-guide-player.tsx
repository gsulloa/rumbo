"use client";

import { useId, useState } from "react";
import {
  FileText,
  LoaderCircle,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { usePlayer, useRegisterFullPlayer } from "./player-provider";
import {
  PLAYBACK_RATES,
  SEEK_STEP_SECONDS,
  formatPlaybackRate,
  formatTime,
  toPlaybackRate,
} from "@/lib/player";

const first = (v: number | readonly number[]) =>
  Array.isArray(v) ? (v[0] ?? 0) : (v as number);

export function AudioGuidePlayer({ className }: { className?: string }) {
  useRegisterFullPlayer();
  const {
    track,
    status,
    currentTime,
    duration,
    rate,
    error,
    hasPrevious,
    hasNext,
    toggle,
    seekBy,
    seekTo,
    setRate,
    previous,
    next,
  } = usePlayer();
  const [dragValue, setDragValue] = useState<number | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);
  const transcriptId = useId();

  if (!track) {
    return (
      <Card className={className}>
        <CardContent>
          <p className="text-muted-foreground">
            Elige una audioguía para escucharla.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className={className}>
      <CardContent className="flex flex-col gap-4">
        <div>
          <h2 className="text-lg font-semibold">{track.title}</h2>
          <p className="text-sm text-muted-foreground">{track.subtitle}</p>
        </div>
        {status === "error" && error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : null}
        <Slider
          aria-label="Posición del audio"
          min={0}
          max={duration > 0 ? duration : 1}
          step={1}
          disabled={duration <= 0}
          value={[dragValue ?? currentTime]}
          onValueChange={(v) => setDragValue(first(v))}
          onValueCommitted={(v) => {
            seekTo(first(v));
            setDragValue(null);
          }}
        />
        <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
          <span>{formatTime(dragValue ?? currentTime)}</span>
          <span>{duration > 0 ? formatTime(duration) : "--:--"}</span>
        </div>
        <div className="flex items-center justify-center gap-4">
          {hasPrevious ? (
            <Button
              variant="ghost"
              className="size-12"
              aria-label="Anterior"
              onClick={previous}
            >
              <SkipBack />
            </Button>
          ) : null}
          <Button
            variant="outline"
            className="size-14 rounded-full"
            aria-label="Retroceder 15 segundos"
            onClick={() => seekBy(-SEEK_STEP_SECONDS)}
          >
            <RotateCcw />
            <span className="text-[10px]">15</span>
          </Button>
          <Button
            className="size-16 rounded-full [&_svg]:size-7"
            aria-label={status === "playing" ? "Pausar" : "Reproducir"}
            onClick={toggle}
          >
            {status === "loading" ? (
              <LoaderCircle className="animate-spin" />
            ) : status === "playing" ? (
              <Pause />
            ) : (
              <Play />
            )}
          </Button>
          <Button
            variant="outline"
            className="size-14 rounded-full"
            aria-label="Avanzar 15 segundos"
            onClick={() => seekBy(SEEK_STEP_SECONDS)}
          >
            <RotateCw />
            <span className="text-[10px]">15</span>
          </Button>
          {hasNext ? (
            <Button
              variant="ghost"
              className="size-12"
              aria-label="Siguiente"
              onClick={next}
            >
              <SkipForward />
            </Button>
          ) : null}
        </div>
        <div className="flex items-center justify-center gap-3">
          <span className="text-sm text-muted-foreground">Velocidad</span>
          <ToggleGroup
            variant="outline"
            value={[String(rate)]}
            onValueChange={(v) => {
              if (v[0]) setRate(toPlaybackRate(Number(v[0])));
            }}
          >
            {PLAYBACK_RATES.map((r) => (
              <ToggleGroupItem
                key={r}
                value={String(r)}
                className="min-h-12 min-w-12"
                aria-label={"Velocidad " + formatPlaybackRate(r)}
              >
                {formatPlaybackRate(r)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <Button
          variant="ghost"
          className="min-h-12 self-start"
          aria-expanded={showTranscript}
          aria-controls={transcriptId}
          onClick={() => setShowTranscript((s) => !s)}
        >
          <FileText />
          {showTranscript ? "Ocultar guion" : "Ver guion"}
        </Button>
        {showTranscript ? (
          <div
            id={transcriptId}
            className="max-h-[50dvh] overflow-y-auto whitespace-pre-line rounded-lg bg-muted p-4 text-base leading-relaxed"
          >
            {track.transcript || "Esta audioguía no tiene guion."}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
