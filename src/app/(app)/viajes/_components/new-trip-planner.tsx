"use client";

import { useMemo, useSyncExternalStore } from "react";
import { useTripDraft } from "@/components/explore/use-trip-draft";
import { draftToTripItems } from "@/lib/trip-itinerary";
import type { TripEditorData } from "@/server/trips";
import { TripPlanner } from "./trip-planner";

const subscribeNoop = () => () => {};

export function NewTripPlanner({ data }: { data: TripEditorData }) {
  const hydrated = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  const { draft, clear } = useTripDraft();
  const { items, dropped } = useMemo(
    () =>
      draftToTripItems(
        draft.items,
        new Set(data.places.map((p) => p.id)),
        new Set(data.routes.map((r) => r.id)),
      ),
    [draft.items, data.places, data.routes],
  );

  if (!hydrated) {
    return <div className="h-96 animate-pulse rounded-lg bg-muted" aria-label="Cargando planificador" />;
  }
  return (
    <TripPlanner
      data={data}
      tripId={null}
      initial={{
        name: draft.destination ? `Viaje a ${draft.destination.name}` : "",
        destination: draft.destination,
        availableMinutes: 240,
        start: null,
        items,
      }}
      onSaved={clear}
      notice={dropped > 0 ? `${dropped} ítems del borrador ya no existen y se omitieron.` : null}
    />
  );
}
