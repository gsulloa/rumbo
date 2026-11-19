"use client";

import Link from "next/link";
import { useMemo } from "react";
import { TriangleAlert } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { LazyRumboMap } from "@/components/map/lazy-rumbo-map";
import { buildItinerary } from "@/lib/trip-itinerary";
import type { TripDetail } from "@/server/trips";
import { formatMinutes } from "@/app/(app)/rutas/_components/format";
import { DeleteTripButton } from "./delete-trip-button";
import { StartRunLink } from "./start-run-link";
import { TripItineraryList } from "./trip-itinerary-list";

export function TripDetailView({
  trip,
  offlineAction,
}: {
  trip: TripDetail;
  offlineAction?: React.ReactNode;
}) {
  const placesById = useMemo(() => new Map(trip.places.map((p) => [p.id, p])), [trip.places]);
  const itinerary = useMemo(
    () =>
      buildItinerary(trip.items, trip.routes, placesById, {
        start: trip.start,
        walkingSpeedKmh: trip.walkingSpeedKmh,
      }),
    [trip.items, trip.routes, placesById, trip.start, trip.walkingSpeedKmh],
  );
  const line = useMemo(
    () => itinerary.stops.map((p) => ({ lat: p.lat, lng: p.lng })),
    [itinerary.stops],
  );
  const visited = itinerary.stops.filter((p) => placesById.get(p.id)?.visited).length;
  const over = itinerary.totalMinutes - trip.availableMinutes;

  return (
    <div className="flex flex-col gap-4">
      <div className="relative h-[40dvh] min-h-64 overflow-hidden rounded-lg border">
        <LazyRumboMap route={line} fitTo="route" />
      </div>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{trip.name}</h1>
        <p className="text-sm text-muted-foreground">{trip.destination.name}</p>
        <p className="text-sm">
          ≈ {formatMinutes(itinerary.totalMinutes)} · caminata{" "}
          {formatMinutes(itinerary.totalWalkMinutes)} · visitas{" "}
          {formatMinutes(itinerary.totalVisitMinutes)} · tiempo disponible{" "}
          {formatMinutes(trip.availableMinutes)}
        </p>
        {over > 0.5 && (
          <p className="flex items-center gap-1 text-sm text-destructive">
            <TriangleAlert className="size-4" aria-hidden />
            Supera tu tiempo disponible en {formatMinutes(over)}.
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          Visitadas {visited} de {itinerary.stops.length}
        </p>
        {itinerary.duplicates.length > 0 && (
          <ul className="text-xs text-muted-foreground">
            {itinerary.duplicates.map((d) => (
              <li key={d.placeId}>«{d.name}» está más de una vez; se cuenta una vez.</li>
            ))}
          </ul>
        )}
      </div>
      <TripItineraryList itinerary={itinerary} />
      <div className="flex flex-wrap items-start gap-2">
        <div className="flex flex-wrap gap-2" data-slot="trip-run-actions">
          {/* RB-9: «Empezar recorrido» · RB-10: «Descargar audios» */}
          {itinerary.stops.length > 0 && <StartRunLink tripId={trip.id} resume={visited > 0} />}
          {offlineAction}
        </div>
        <Link href={`/viajes/${trip.id}/editar`} className={buttonVariants({ variant: "outline" })}>
          Editar
        </Link>
        <DeleteTripButton id={trip.id} name={trip.name} />
      </div>
    </div>
  );
}
