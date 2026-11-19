"use client";

import { useState } from "react";
import { Check, Headphones, SkipForward } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DirectionsLink } from "@/components/places/directions-link";
import { formatDistance } from "@/lib/library";
import type { RunStop } from "@/lib/trip-run";
import { formatMinutes } from "@/app/(app)/rutas/_components/format";

const timeFormat = new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit" });

export function TripRunCurrentStop({
  stop,
  total,
  distanceMeters,
  walkMinutes,
  hasGuide,
  canListen,
  pending,
  onListen,
  onMarkVisited,
  onSkip,
}: {
  stop: RunStop;
  total: number;
  distanceMeters: number | null;
  walkMinutes: number | null;
  hasGuide: boolean;
  canListen: boolean;
  pending: boolean;
  onListen: () => void;
  onMarkVisited: (notes: string) => Promise<boolean>;
  onSkip: () => void;
}) {
  const [note, setNote] = useState("");
  const { place } = stop;

  return (
    <div className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex flex-col gap-0.5">
        <p className="text-xs text-muted-foreground">
          Parada {stop.number} de {total}
        </p>
        <h3 className="text-lg font-semibold">{place.name}</h3>
        {stop.routeLabel && (
          <p className="text-sm text-muted-foreground">Ruta: {stop.routeLabel}</p>
        )}
        {stop.status === "visited" && stop.visit && (
          <p className="text-sm">
            Visitada · {timeFormat.format(stop.visit.visitedAt)}
            {stop.visit.notes ? ` · ${stop.visit.notes}` : ""}
          </p>
        )}
        {stop.status === "skipped" && <p className="text-sm">Omitida</p>}
        <p className="text-sm text-muted-foreground">
          {distanceMeters !== null && walkMinutes !== null
            ? `${formatDistance(distanceMeters)} · ${formatMinutes(walkMinutes)} a pie`
            : "Sin ubicación"}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <DirectionsLink lat={place.lat} lng={place.lng} />
        {canListen ? (
          <Button size="sm" onClick={onListen}>
            <Headphones />
            Escuchar
          </Button>
        ) : hasGuide ? (
          <Button size="sm" disabled>
            <Headphones />
            Sin audio todavía
          </Button>
        ) : (
          <Button size="sm" disabled>
            <Headphones />
            Sin audioguía
          </Button>
        )}
      </div>
      {stop.status !== "visited" && (
        <div className="flex flex-col gap-2">
          <Input
            placeholder="Nota (opcional)"
            maxLength={500}
            value={note}
            aria-label="Nota de la visita"
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={pending}
              onClick={async () => {
                if (await onMarkVisited(note)) setNote("");
              }}
            >
              <Check />
              Marcar visitado
            </Button>
            {stop.status === "pending" && (
              <Button variant="ghost" disabled={pending} onClick={onSkip}>
                <SkipForward />
                Saltar
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
