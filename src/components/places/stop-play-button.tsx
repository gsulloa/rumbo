"use client";

import { Headphones } from "lucide-react";
import { AudioGuidePlayer } from "@/components/audio/audio-guide-player";
import { usePlayer } from "@/components/audio/player-provider";
import { Button } from "@/components/ui/button";
import { trackGuideId } from "@/lib/guide-track";
import type { Track } from "@/lib/player";

export function StopPlayButton({ track, durationLabel }: { track: Track; durationLabel: string }) {
  const { track: current, load } = usePlayer();
  const isCurrent = current !== null && trackGuideId(current.id) === trackGuideId(track.id);

  return (
    <div className="flex flex-col gap-3">
      <Button
        variant="outline"
        className="min-h-11 self-start"
        onClick={() => load(track, { autoplay: true })}
      >
        <Headphones />
        Escuchar · {durationLabel}
      </Button>
      {isCurrent ? <AudioGuidePlayer /> : null}
    </div>
  );
}
