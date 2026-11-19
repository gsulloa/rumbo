"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Headphones, LocateFixed } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useGeolocation } from "@/components/map/use-geolocation";
import { formatDistance, sortByDistance } from "@/lib/library";
import type { LibraryItem } from "@/server/library";

type Row = LibraryItem & { distanceMeters?: number };

export function LibraryList({ items }: { items: LibraryItem[] }) {
  const [near, setNear] = useState(false);
  const geo = useGeolocation();

  const rows = useMemo<Row[]>(
    () => (near && geo.position ? sortByDistance(items, geo.position) : items),
    [items, near, geo.position],
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant={near ? "default" : "outline"}
          size="sm"
          aria-pressed={near}
          onClick={() => {
            if (near) {
              setNear(false);
              geo.stop();
            } else {
              setNear(true);
              geo.start();
            }
          }}
        >
          <LocateFixed />
          Cerca de mí
        </Button>
        {near && geo.status === "prompting" ? (
          <span className="text-sm text-muted-foreground">Obteniendo tu ubicación…</span>
        ) : null}
        {near && geo.error ? <span className="text-sm text-destructive">{geo.error}</span> : null}
      </div>
      <ul className="flex flex-col gap-2">
        {rows.map((p) => (
          <li key={p.id}>
            <Link
              href={`/lugares/${p.slug}`}
              className="flex min-h-14 items-center justify-between gap-3 rounded-lg border p-3 hover:bg-muted"
            >
              <div className="min-w-0">
                <p className="font-medium">{p.name}</p>
                <p className="line-clamp-1 text-sm text-muted-foreground">
                  {[p.city, p.summary].filter(Boolean).join(" · ")}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1 text-xs text-muted-foreground">
                {p.hasGuide ? (
                  <span className="inline-flex items-center gap-1">
                    <Headphones className="size-3" />
                    Audioguía
                  </span>
                ) : null}
                {p.visited ? (
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="size-3" />
                    Visitado
                  </span>
                ) : (
                  <span>Pendiente</span>
                )}
                {p.distanceMeters !== undefined ? (
                  <span>{formatDistance(p.distanceMeters)}</span>
                ) : null}
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
