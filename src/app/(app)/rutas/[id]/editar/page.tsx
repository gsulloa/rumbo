import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/server/auth";
import { getRouteEditorData } from "@/server/routes";
import { RouteEditor } from "../../_components/route-editor";

export const metadata = { title: "Editar ruta" };

async function EditLoader({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await requireUser();
  const data = await getRouteEditorData(userId, id);
  if (!data) notFound();
  return <RouteEditor data={data} />;
}

export default function EditarRutaPage({ params }: PageProps<"/rutas/[id]/editar">) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-lg bg-muted" aria-label="Cargando editor" />}>
      <EditLoader params={params} />
    </Suspense>
  );
}
