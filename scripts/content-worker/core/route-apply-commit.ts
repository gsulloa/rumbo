import { and, eq, isNull } from "drizzle-orm";
import { routes } from "../../../src/db/schema.ts";
import { CAR_ESTIMATE_SPEED_KMH, type RouteMode } from "../../../src/lib/route-requests.ts";
import type { ScriptDb } from "../../content-import/core/db.ts";
import { ImportError } from "../../content-import/core/errors.ts";
import {
  insertGuide,
  insertPlace,
  insertRoute,
  replaceRouteItems,
} from "../../content-import/core/repo.ts";
import { completeRouteRequest } from "./repo.ts";
import type { RoutePlan } from "./route-apply.ts";

/** Escribe lugares nuevos, guías, ruta, ítems y cierra la solicitud: todo o nada. */
export async function commitRouteApply(
  db: ScriptDb,
  plan: Extract<RoutePlan, { ok: true }>,
  requestId: string,
  mode: RouteMode,
): Promise<{ routeId: string; places: number; guides: number }> {
  return db.transaction(async (tx) => {
    const ids = new Map(Object.entries(plan.existingPlaceIds));
    for (const np of plan.newPlaces) ids.set(np.slug, await insertPlace(tx, np.values));
    for (const g of plan.newGuides) await insertGuide(tx, ids.get(g.placeSlug)!, g.values);
    const routeId = await insertRoute(tx, plan.route);
    if (mode === "car") {
      await tx
        .update(routes)
        .set({ walkingSpeedKmh: CAR_ESTIMATE_SPEED_KMH })
        .where(and(eq(routes.id, routeId), isNull(routes.userId)));
    }
    await replaceRouteItems(
      tx,
      routeId,
      plan.route.items.map((i) => {
        if (!("place" in i)) throw new ImportError("write", "Ítem de ruta inesperado");
        return { placeId: ids.get(i.place)!, childRouteId: null };
      }),
    );
    if (!(await completeRouteRequest(tx, requestId, routeId))) {
      throw new ImportError("write", "La solicitud ya no está abierta; no se crea la ruta");
    }
    return { routeId, places: plan.newPlaces.length, guides: plan.newGuides.length };
  });
}
