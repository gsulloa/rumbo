"use client";

import { useEffect } from "react";
import { LoaderCircle, Pause, Play, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePlayer } from "./player-provider";

export function MiniPlayer() {
  const { track, fullPlayerMounted, status, currentTime, duration, error, toggle, close } =
    usePlayer();
  const visible = !!track && !fullPlayerMounted;

  // Expone la altura del mini-player (barra de 2px + fila de 4rem) para que otras
  // vistas a pantalla completa (mapa) reserven espacio: var(--mini-player-height).
  useEffect(() => {
    if (!visible) return;
    const root = document.documentElement;
    root.style.setProperty("--mini-player-height", "calc(4rem + 2px)");
    return () => root.style.setProperty("--mini-player-height", "0px");
  }, [visible]);

  if (!track || !visible) return null;
  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const isError = status === "error";

  return (
    <>
      <div aria-hidden="true" className="h-16" />
      <div
        role="region"
        aria-label="Reproductor"
        className="fixed inset-x-0 z-20 bottom-[calc(3.5rem+1px+env(safe-area-inset-bottom))] border-t bg-background/95 backdrop-blur md:bottom-0 md:left-60"
      >
        <div className="h-0.5 bg-muted">
          <div className="h-full bg-primary" style={{ width: pct + "%" }} />
        </div>
        <div className="flex h-16 items-center gap-2 px-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{track.title}</p>
            <p
              className={
                "truncate text-xs " +
                (isError ? "text-destructive" : "text-muted-foreground")
              }
            >
              {isError && error ? error : track.subtitle}
            </p>
          </div>
          <Button
            variant="ghost"
            className="size-12"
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
            variant="ghost"
            className="size-12"
            aria-label="Cerrar reproductor"
            onClick={close}
          >
            <X />
          </Button>
        </div>
      </div>
    </>
  );
}
