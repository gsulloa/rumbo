import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/server/auth";
import { getTripEditorData } from "@/server/trips";
import { NewTripPlanner } from "../_components/new-trip-planner";

export const metadata = { title: "Nuevo viaje" };

function PlannerSkeleton() {
  return <div className="h-96 animate-pulse rounded-lg bg-muted" aria-label="Cargando planificador" />;
}

async function NewTripLoader() {
  const userId = await requireUser();
  const data = await getTripEditorData(userId, null);
  if (!data) notFound();
  return <NewTripPlanner data={data} />;
}

export default function NuevoViajePage() {
  return (
    <Suspense fallback={<PlannerSkeleton />}>
      <NewTripLoader />
    </Suspense>
  );
}
