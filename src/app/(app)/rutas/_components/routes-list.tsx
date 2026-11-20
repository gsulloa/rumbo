import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/server/auth";
import { listRoutes } from "@/server/routes";
import { formatMinutes, formatPlaces, formatRoutes, formatTrips } from "./format";
import { UseInTripButton } from "./use-in-trip-button";

const badge = "rounded-full border px-2 py-0.5 text-xs";

export async function RoutesList() {
  const userId = await requireUser();
  const routes = await listRoutes(userId);

  if (routes.length === 0) {
    return (
      <Card>
        <CardContent className="text-sm text-muted-foreground">
          Todavía no hay rutas. Crea la primera con “Nueva ruta”.
        </CardContent>
      </Card>
    );
  }

  return (
    <ul className="flex flex-col gap-3">
      {routes.map((r) => (
        <li key={r.id}>
          <Card>
            <CardContent className="flex flex-col gap-2">
              <Link href={`/rutas/${r.id}`} className="text-base font-medium hover:underline">
                {r.name}
              </Link>
              <p className="text-sm text-muted-foreground">
                {formatPlaces(r.placeCount)} · ≈ {formatMinutes(r.totalMinutes)}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {r.curated && <span className={badge}>Curada</span>}
                {r.hasChildren && <span className={badge}>Contiene rutas</span>}
                {r.usedInRoutes > 0 && (
                  <span className={badge}>Usada en {formatRoutes(r.usedInRoutes)}</span>
                )}
                {r.usedInTrips > 0 && (
                  <span className={badge}>Usada en {formatTrips(r.usedInTrips)}</span>
                )}
              </div>
              <div>
                <UseInTripButton id={r.id} name={r.name} size="sm" />
              </div>
            </CardContent>
          </Card>
        </li>
      ))}
    </ul>
  );
}
