import { Suspense } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { bboxAround } from "@/lib/route-requests";
import { requireUser } from "@/server/auth";
import { getPlaceById } from "@/server/places";
import { RouteRequestForm } from "../_components/route-request-form";

export const metadata = { title: "Solicitar ruta" };

export default function SolicitarRutaPage({ searchParams }: PageProps<"/rutas/solicitar">) {
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <Link
        href="/rutas"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Rutas
      </Link>
      <h1 className="text-2xl font-semibold">Solicitar ruta</h1>
      <p className="text-sm text-muted-foreground">
        Describe la ruta que te gustaría. El agente de contenido la arma con lugares del catálogo (y
        agrega lugares nuevos si hace falta). Queda disponible para todos en Rutas y verás el estado
        en Solicitudes.
      </p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-lg bg-muted" />}>
        <FormLoader searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function FormLoader({
  searchParams,
}: {
  searchParams: PageProps<"/rutas/solicitar">["searchParams"];
}) {
  const { desde } = await searchParams;
  await requireUser();
  const place = typeof desde === "string" ? await getPlaceById(desde) : null;
  const start = place ? { id: place.id, name: place.name } : null;
  const initialArea = place
    ? {
        name: place.city ?? place.name,
        center: { lat: place.lat, lng: place.lng },
        bbox: bboxAround({ lat: place.lat, lng: place.lng }, 3),
      }
    : null;
  return <RouteRequestForm start={start} initialArea={initialArea} />;
}
