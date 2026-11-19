import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/server/auth";
import { listTrips } from "@/server/trips";
import { formatMinutes, formatPlaces } from "@/app/(app)/rutas/_components/format";

const dateFormat = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium" });

export async function TripsList() {
  const userId = await requireUser();
  const trips = await listTrips(userId);

  if (trips.length === 0) {
    return (
      <Card>
        <CardContent className="text-sm text-muted-foreground">
          Todavía no tienes viajes. Crea uno con “Nuevo viaje” o desde el mapa con «Agregar al
          viaje».
        </CardContent>
      </Card>
    );
  }

  return (
    <ul className="flex flex-col gap-3">
      {trips.map((t) => (
        <li key={t.id}>
          <Card>
            <CardContent className="flex flex-col gap-1">
              <Link href={`/viajes/${t.id}`} className="text-base font-medium hover:underline">
                {t.name}
              </Link>
              <p className="text-sm text-muted-foreground">{t.destinationName}</p>
              <p className="text-sm">
                {formatPlaces(t.stopCount)}
                {t.plannedTotalMinutes !== null && ` · ≈ ${formatMinutes(t.plannedTotalMinutes)}`}
              </p>
              <p className="text-xs text-muted-foreground">
                Visitadas {t.visitedCount}/{t.stopCount} · Actualizado el{" "}
                {dateFormat.format(t.updatedAt)}
              </p>
            </CardContent>
          </Card>
        </li>
      ))}
    </ul>
  );
}
