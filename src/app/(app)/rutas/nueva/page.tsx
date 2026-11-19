import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/server/auth";
import { getRouteEditorData } from "@/server/routes";
import { RouteEditor } from "../_components/route-editor";

export const metadata = { title: "Nueva ruta" };

async function NewLoader() {
  const userId = await requireUser();
  const data = await getRouteEditorData(userId, null);
  if (!data) notFound();
  return <RouteEditor data={data} />;
}

export default function NuevaRutaPage() {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-lg bg-muted" aria-label="Cargando editor" />}>
      <NewLoader />
    </Suspense>
  );
}
