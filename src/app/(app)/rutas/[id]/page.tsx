import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/server/auth";
import { getRouteTree } from "@/server/routes";
import { RouteDetailView } from "../_components/route-detail-view";

export const metadata = { title: "Ruta" };

function DetailSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-label="Cargando ruta">
      <div className="h-64 animate-pulse rounded-lg bg-muted" />
      <div className="h-8 w-1/2 animate-pulse rounded bg-muted" />
      <div className="h-24 animate-pulse rounded bg-muted" />
    </div>
  );
}

async function RouteDetailLoader({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await requireUser();
  const tree = await getRouteTree(userId, id);
  if (!tree) notFound();
  return <RouteDetailView tree={tree} />;
}

export default function RutaPage({ params }: PageProps<"/rutas/[id]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <RouteDetailLoader params={params} />
    </Suspense>
  );
}
