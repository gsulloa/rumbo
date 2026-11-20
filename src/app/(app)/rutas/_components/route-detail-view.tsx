"use client";

import Link from "next/link";
import { useMemo } from "react";
import { buttonVariants } from "@/components/ui/button";
import { LazyRumboMap } from "@/components/map/lazy-rumbo-map";
import type { RouteTree } from "@/server/routes";
import { DeleteRouteButton } from "./delete-route-button";
import { formatMinutes } from "./format";
import { RouteItemsTree } from "./route-items-tree";
import { UseInTripButton } from "./use-in-trip-button";

export function RouteDetailView({ tree }: { tree: RouteTree }) {
  const route = useMemo(
    () => tree.stops.map((p) => ({ lat: p.lat, lng: p.lng })),
    [tree.stops],
  );
  const { usage } = tree;
  const used = usage.routes.length > 0 || usage.trips.length > 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="relative h-[40dvh] min-h-64 overflow-hidden rounded-lg border">
        <LazyRumboMap route={route} fitTo="route" />
      </div>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{tree.name}</h1>
        {tree.curated && (
          <p className="text-sm text-muted-foreground">
            Ruta curada del catálogo: no se puede editar. Úsala en un viaje o crea una ruta propia
            con sus lugares.
          </p>
        )}
        {tree.description && <p className="text-sm text-muted-foreground">{tree.description}</p>}
        <p className="text-sm">
          ≈ {formatMinutes(tree.totalMinutes)} · visitas {formatMinutes(tree.visitMinutes)} ·
          caminata {formatMinutes(tree.walkMinutes)}
        </p>
      </div>
      <RouteItemsTree items={tree.items} />
      {used && (
        <p className="text-sm text-muted-foreground">
          Se usa en:{" "}
          {usage.routes.map((r, i) => (
            <span key={r.id}>
              {i > 0 && ", "}
              rutas{" "}
              <Link href={`/rutas/${r.id}`} className="underline">
                «{r.name}»
              </Link>
            </span>
          ))}
          {usage.routes.length > 0 && usage.trips.length > 0 && "; "}
          {usage.trips.length > 0 &&
            `viajes ${usage.trips.map((t) => `«${t.name}»`).join(", ")}`}
        </p>
      )}
      <div className="flex flex-wrap items-start gap-2">
        {tree.curated ? null : (
          <Link
            href={`/rutas/${tree.id}/editar`}
            className={buttonVariants({ variant: "outline" })}
          >
            Editar
          </Link>
        )}
        <UseInTripButton id={tree.id} name={tree.name} />
        {tree.curated ? null : <DeleteRouteButton id={tree.id} name={tree.name} />}
      </div>
    </div>
  );
}
