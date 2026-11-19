import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ExplorerSkeleton } from "@/components/explore/explorer-frame";
import { requireUser } from "@/server/auth";
import { getTripRun } from "@/server/trip-run";
import { TripRunView } from "../../_components/trip-run-view";

export const metadata = { title: "Recorrido" };

async function TripRunLoader({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await requireUser();
  const data = await getTripRun(userId, id);
  if (!data) notFound();
  return <TripRunView data={data} />;
}

export default function RecorridoPage({ params }: PageProps<"/viajes/[id]/recorrido">) {
  return (
    <>
      <h1 className="sr-only">Recorrido</h1>
      <Suspense fallback={<ExplorerSkeleton />}>
        <TripRunLoader params={params} />
      </Suspense>
    </>
  );
}
