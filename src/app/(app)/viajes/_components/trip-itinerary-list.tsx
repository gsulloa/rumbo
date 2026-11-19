"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Footprints, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Itinerary } from "@/lib/trip-itinerary";
import { formatMinutes, formatPlaces } from "@/app/(app)/rutas/_components/format";

const chip = "rounded-full border px-2 py-0.5 text-xs";

export function TripItineraryList({
  itinerary,
  onMove,
  onRemove,
}: {
  itinerary: Itinerary;
  onMove?: (index: number, delta: -1 | 1) => void;
  onRemove?: (index: number) => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const { entries } = itinerary;

  if (entries.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Agrega lugares o rutas para armar el itinerario.
      </p>
    );
  }

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <ol className="flex flex-col gap-2">
      {entries.map((entry, index) => {
        const controls =
          onMove || onRemove ? (
            <div className="ml-auto flex shrink-0 items-center gap-0.5">
              {onMove && (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Subir «${entry.name}»`}
                    disabled={index === 0}
                    onClick={() => onMove(index, -1)}
                  >
                    <ArrowUp aria-hidden />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Bajar «${entry.name}»`}
                    disabled={index === entries.length - 1}
                    onClick={() => onMove(index, 1)}
                  >
                    <ArrowDown aria-hidden />
                  </Button>
                </>
              )}
              {onRemove && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Quitar «${entry.name}»`}
                  onClick={() => onRemove(index)}
                >
                  <X aria-hidden />
                </Button>
              )}
            </div>
          ) : null;

        const walkLine =
          entry.walkInMinutes > 0 ? (
            <p className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">
              <Footprints className="size-3" aria-hidden />
              {formatMinutes(entry.walkInMinutes)} a pie
            </p>
          ) : null;

        if (entry.kind === "place") {
          const stop = entry.stops[0];
          return (
            <li key={entry.key}>
              {walkLine}
              <div className="flex items-center gap-2 text-sm">
                {stop ? (
                  <>
                    <span className="w-6 text-right text-muted-foreground">{stop.number}.</span>
                    <span className="font-medium">{entry.name}</span>
                    {stop.duplicate ? (
                      <span className="text-muted-foreground">(repetido, nº {stop.number})</span>
                    ) : (
                      <span className="text-muted-foreground">{stop.place.visitMinutes} min</span>
                    )}
                    {stop.place.hasGuide && <span className={chip}>Audioguía</span>}
                  </>
                ) : (
                  <span className="font-medium text-muted-foreground">{entry.name}</span>
                )}
                {controls}
              </div>
            </li>
          );
        }

        const open = expanded.has(entry.key);
        const panelId = `trip-route-${entry.key}`;
        const counted = entry.stops.filter((s) => !s.duplicate).length;
        return (
          <li key={entry.key}>
            {walkLine}
            <div className="rounded-lg border">
              <div className="flex items-center gap-1 pr-1">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left text-sm"
                  aria-expanded={open}
                  aria-controls={panelId}
                  onClick={() => toggle(entry.key)}
                >
                  {open ? (
                    <ChevronDown className="size-4 shrink-0" aria-hidden />
                  ) : (
                    <ChevronRight className="size-4 shrink-0" aria-hidden />
                  )}
                  <span className="font-medium">{entry.name}</span>
                  <span className="text-muted-foreground">
                    {formatPlaces(counted)} · ≈ {formatMinutes(entry.minutes)}
                  </span>
                </button>
                {controls}
              </div>
              {open && (
                <ol id={panelId} className="flex flex-col gap-1 border-t px-3 py-2">
                  {entry.stops.map((s, i) => (
                    <li key={`${s.place.id}-${i}`} className="flex flex-wrap items-baseline gap-2 text-sm">
                      <span className="w-6 text-right text-muted-foreground">{s.number}.</span>
                      <span>{s.place.name}</span>
                      <span className="text-muted-foreground">{s.place.visitMinutes} min</span>
                      {i > 0 && s.walkFromPrevMinutes > 0 && (
                        <span className="text-muted-foreground">
                          · {formatMinutes(s.walkFromPrevMinutes)} a pie
                        </span>
                      )}
                      {s.duplicate && <span className="text-muted-foreground">(repetido)</span>}
                      {s.place.hasGuide && <span className={chip}>Audioguía</span>}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
