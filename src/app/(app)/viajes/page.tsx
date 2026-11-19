import Link from "next/link";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { TripsList } from "./_components/trips-list";

export const metadata = { title: "Viajes" };

function ListSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-label="Cargando viajes">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />
      ))}
    </div>
  );
}

export default function ViajesPage() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Viajes</h1>
        <Link href="/viajes/nuevo" className={buttonVariants()}>
          Nuevo viaje
        </Link>
      </div>
      <Suspense fallback={<ListSkeleton />}>
        <TripsList />
      </Suspense>
    </div>
  );
}
