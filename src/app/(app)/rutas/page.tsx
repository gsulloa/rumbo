import Link from "next/link";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { RoutesList } from "./_components/routes-list";

export const metadata = { title: "Rutas" };

function ListSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-label="Cargando rutas">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />
      ))}
    </div>
  );
}

export default function RutasPage() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Rutas</h1>
        <div className="flex gap-2">
          <Link href="/rutas/solicitar" className={buttonVariants({ variant: "outline" })}>
            Solicitar ruta
          </Link>
          <Link href="/rutas/nueva" className={buttonVariants()}>
            Nueva ruta
          </Link>
        </div>
      </div>
      <Suspense fallback={<ListSkeleton />}>
        <RoutesList />
      </Suspense>
    </div>
  );
}
