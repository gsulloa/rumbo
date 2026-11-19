import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/server/auth";
import { getTripDetail } from "@/server/trips";
import { TripDetailView } from "../_components/trip-detail-view";

export const metadata = { title: "Viaje" };

function DetailSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-label="Cargando viaje">
      <div className="h-64 animate-pulse rounded-lg bg-muted" />
      <div className="h-8 w-1/2 animate-pulse rounded bg-muted" />
      <div className="h-24 animate-pulse rounded bg-muted" />
    </div>
  );
}

async function TripDetailLoader({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await requireUser();
  const trip = await getTripDetail(userId, id);
  if (!trip) notFound();
  return <TripDetailView trip={trip} />;
}

export default function ViajePage({ params }: PageProps<"/viajes/[id]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <TripDetailLoader params={params} />
    </Suspense>
  );
}
