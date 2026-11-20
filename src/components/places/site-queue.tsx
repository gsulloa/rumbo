"use client";

import { useEffect, useEffectEvent, useMemo } from "react";
import { usePlayer } from "@/components/audio/player-provider";
import { trackGuideId } from "@/lib/guide-track";
import type { Track } from "@/lib/player";
import { guidedNeighbors } from "@/lib/trip-run";

/**
 * Registra en el reproductor la cola de la ficha de un sitio: guía general y puntos internos con
 * audio, en orden. Anterior/siguiente (también desde la pantalla bloqueada) y avance automático
 * al terminar una pista. No renderiza nada.
 */
export function SiteQueue({ tracks }: { tracks: Track[] }) {
  const { track, load, setQueueHandlers } = usePlayer();
  const ids = useMemo(() => tracks.map((t) => t.id), [tracks]);
  // Escuchar la versión corta de una guía también cuenta como su posición en la cola.
  const currentGuide = track ? trackGuideId(track.id) : null;
  const currentId =
    currentGuide === null ? null : (ids.find((id) => trackGuideId(id) === currentGuide) ?? null);
  const { previous, next } = guidedNeighbors(ids, currentId, new Set(ids));

  const playTrack = useEffectEvent((id: string) => {
    const t = tracks.find((x) => x.id === id);
    if (t) load(t, { autoplay: true });
  });

  useEffect(() => {
    if (currentId === null) return;
    return setQueueHandlers({
      onPrevious: previous ? () => playTrack(previous) : undefined,
      onNext: next ? () => playTrack(next) : undefined,
      onEnded: next ? () => playTrack(next) : undefined,
    });
  }, [currentId, previous, next, setQueueHandlers]);

  return null;
}
