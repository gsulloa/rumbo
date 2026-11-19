"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { z } from "zod";
import { AudioGuidePlayer } from "@/components/audio/audio-guide-player";
import { usePlayer } from "@/components/audio/player-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DEV_TRACKS } from "./fixtures";

export function DevAudioDemo() {
  const { track, status, load, setQueueHandlers } = usePlayer();
  const [queueOn, setQueueOn] = useState(false);
  const [url, setUrl] = useState("");

  const currentId = track?.id;
  useEffect(() => {
    if (!queueOn) return;
    const other = () =>
      DEV_TRACKS.find((t) => t.id !== currentId) ?? DEV_TRACKS[0];
    return setQueueHandlers({
      onPrevious: () => load(other(), { autoplay: true }),
      onNext: () => load(other(), { autoplay: true }),
    });
  }, [queueOn, currentId, load, setQueueHandlers]);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = z.string().url().safeParse(url.trim());
    if (!parsed.success) {
      toast.error("URL inválida");
      return;
    }
    const href = parsed.data;
    load(
      {
        id: "dev-url:" + href,
        title: "Audio externo",
        subtitle: new URL(href).hostname,
        url: href,
        transcript: "",
      },
      { autoplay: true },
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        {DEV_TRACKS.map((t) => {
          const active = track?.id === t.id;
          return (
            <Card key={t.id} aria-current={active ? "true" : undefined}>
              <CardContent className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{t.title}</p>
                  <p className="text-sm text-muted-foreground">
                    {t.subtitle}
                    {active
                      ? status === "playing"
                        ? " · Sonando"
                        : " · En pausa"
                      : ""}
                  </p>
                </div>
                <Button
                  className="min-h-12"
                  onClick={() => load(t, { autoplay: true })}
                >
                  Reproducir
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Button
        variant="outline"
        className="min-h-12 self-start"
        aria-pressed={queueOn}
        onClick={() => setQueueOn((v) => !v)}
      >
        Simular cola (anterior/siguiente): {queueOn ? "sí" : "no"}
      </Button>

      <form onSubmit={onSubmit} className="flex flex-col gap-2">
        <label htmlFor="dev-audio-url" className="text-sm font-medium">
          Probar con una URL
        </label>
        <Input
          id="dev-audio-url"
          type="url"
          required
          placeholder="https://…/audio.mp3"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <Button type="submit" className="min-h-12 self-start">
          Cargar y reproducir
        </Button>
      </form>

      <AudioGuidePlayer />

      <p className="text-sm text-muted-foreground">
        Navega a otra sección (<Link href="/lugares" className="underline">Lugares</Link>{" "}
        o <Link href="/rutas" className="underline">Rutas</Link>): el audio debe
        seguir y aparecer el mini-player.
      </p>
    </div>
  );
}
