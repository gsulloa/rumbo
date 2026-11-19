import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/server/auth";
import { getTripEditorData } from "@/server/trips";
import { TripPlanner } from "../../_components/trip-planner";

export const metadata = { title: "Editar viaje" };

function PlannerSkeleton() {
  return <div className="h-96 animate-pulse rounded-lg bg-muted" aria-label="Cargando planificador" />;
}

async function EditTripLoader({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await requireUser();
  const data = await getTripEditorData(userId, id);
  if (!data || !data.trip) notFound();
  const { trip } = data;
  const d = trip.destination;
  return (
    <TripPlanner
      data={data}
      tripId={trip.id}
      initial={{
        name: trip.name,
        destination: {
          name: d.name,
          center: { lat: d.lat, lng: d.lng },
          bbox: d.bbox ?? [d.lng, d.lat, d.lng, d.lat],
        },
        availableMinutes: trip.availableMinutes,
        start: trip.start,
        items: trip.items,
      }}
    />
  );
}

export default function EditarViajePage({ params }: PageProps<"/viajes/[id]/editar">) {
  return (
    <Suspense fallback={<PlannerSkeleton />}>
      <EditTripLoader params={params} />
    </Suspense>
  );
}
