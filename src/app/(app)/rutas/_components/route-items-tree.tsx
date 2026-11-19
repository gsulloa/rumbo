"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { RouteTreeItem } from "@/server/routes";
import { formatMinutes, formatPlaces } from "./format";

export function RouteItemsTree({ items }: { items: RouteTreeItem[] }) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  // Numeración global: un lugar ya numerado no se renumera.
  const numbers = new Map<string, number>();
  const number = (placeId: string) => {
    let n = numbers.get(placeId);
    if (n === undefined) {
      n = numbers.size + 1;
      numbers.set(placeId, n);
    }
    return n;
  };
  for (const item of items) {
    if (item.kind === "place") number(item.place.id);
    else for (const p of item.route.places) number(p.id);
  }

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <ol className="flex flex-col gap-2">
      {items.map((item) => {
        if (item.kind === "place") {
          return (
            <li key={`p-${item.place.id}`} className="flex items-baseline gap-2 text-sm">
              <span className="w-6 text-right text-muted-foreground">{number(item.place.id)}.</span>
              <span className="font-medium">{item.place.name}</span>
              <span className="text-muted-foreground">{item.place.visitMinutes} min</span>
            </li>
          );
        }
        const { route } = item;
        const open = expanded.has(route.id);
        const panelId = `route-panel-${route.id}`;
        return (
          <li key={`r-${route.id}`} className="rounded-lg border">
            <button
              type="button"
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
              aria-expanded={open}
              aria-controls={panelId}
              onClick={() => toggle(route.id)}
            >
              {open ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
              <span className="font-medium">{route.name}</span>
              <span className="text-muted-foreground">
                {formatPlaces(route.places.length)} · ≈ {formatMinutes(route.totalMinutes)}
              </span>
            </button>
            {open && (
              <ol id={panelId} className="flex flex-col gap-1 border-t px-3 py-2">
                {route.places.map((p) => (
                  <li key={p.id} className="flex items-baseline gap-2 text-sm">
                    <span className="w-6 text-right text-muted-foreground">{number(p.id)}.</span>
                    <span>{p.name}</span>
                    <span className="text-muted-foreground">{p.visitMinutes} min</span>
                  </li>
                ))}
              </ol>
            )}
          </li>
        );
      })}
    </ol>
  );
}
