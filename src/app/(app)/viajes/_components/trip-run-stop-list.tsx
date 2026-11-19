"use client";

import { useId, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  Headphones,
  SkipForward,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { RunGroup, RunStop } from "@/lib/trip-run";
import { cn } from "@/lib/utils";

function StatusIcon({ status }: { status: RunStop["status"] }) {
  if (status === "visited") return <Check className="size-4" aria-label="Visitada" />;
  if (status === "skipped") return <SkipForward className="size-4" aria-label="Omitida" />;
  return <Circle className="size-4 text-muted-foreground" aria-label="Pendiente" />;
}

export function TripRunStopList({
  groups,
  currentPlaceId,
  guided,
  canUndo,
  pending,
  onSelect,
  onUndo,
}: {
  groups: RunGroup[];
  currentPlaceId: string | null;
  guided: ReadonlySet<string>;
  canUndo: boolean;
  pending: boolean;
  onSelect: (placeId: string) => void;
  onUndo: () => void;
}) {
  const baseId = useId();
  const [expanded, setExpanded] = useState<Set<string>>(
    () =>
      new Set(
        groups.filter((g) => g.stops.some((s) => s.place.id === currentPlaceId)).map((g) => g.key),
      ),
  );
  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const row = (stop: RunStop) => {
    const isCurrent = stop.place.id === currentPlaceId;
    return (
      <li key={stop.place.id}>
        <button
          type="button"
          onClick={() => onSelect(stop.place.id)}
          aria-current={isCurrent ? "step" : undefined}
          className={cn(
            "flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm",
            isCurrent && "bg-muted",
          )}
        >
          <span className="w-5 shrink-0 text-xs text-muted-foreground">{stop.number}</span>
          <span className="min-w-0 flex-1 truncate">{stop.place.name}</span>
          {isCurrent && <span className="rounded-full border px-2 py-0.5 text-xs">Actual</span>}
          {guided.has(stop.place.id) && (
            <Headphones className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          )}
          <StatusIcon status={stop.status} />
        </button>
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Paradas</h3>
        {canUndo && (
          <Button variant="ghost" size="sm" disabled={pending} onClick={onUndo}>
            <Undo2 />
            Deshacer última marca
          </Button>
        )}
      </div>
      <ol className="flex flex-col gap-1">
        {groups.map((group) => {
          if (group.kind === "place") return group.stops.map(row);
          const open = expanded.has(group.key);
          const panelId = `${baseId}-${group.key}`;
          return (
            <li key={group.key}>
              <button
                type="button"
                onClick={() => toggle(group.key)}
                aria-expanded={open}
                aria-controls={panelId}
                className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm font-medium"
              >
                {open ? (
                  <ChevronDown className="size-4" aria-hidden />
                ) : (
                  <ChevronRight className="size-4" aria-hidden />
                )}
                <span className="min-w-0 flex-1 truncate">{group.name}</span>
                <span className="text-xs text-muted-foreground">
                  {group.visitedCount}/{group.stops.length}
                </span>
              </button>
              {open && (
                <ol id={panelId} className="ml-4 flex flex-col gap-1 border-l pl-2">
                  {group.stops.map(row)}
                </ol>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
