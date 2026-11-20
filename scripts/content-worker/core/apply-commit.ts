import type { ScriptDb } from "../../content-import/core/db.ts";
import { insertGuide, updateGuide } from "../../content-import/core/repo.ts";
import type { ApplyStep } from "./apply.ts";
import { completeRequest } from "./repo.ts";

/** Escribe todos los pasos (y cierra la solicitud) en una sola transacción: todo o nada. */
export async function commitGuideApply(
  db: ScriptDb,
  userId: string,
  steps: ApplyStep[],
  requestId: string | null,
): Promise<{ created: number; updated: number; requestClosed: boolean }> {
  return db.transaction(async (tx) => {
    let created = 0;
    let updated = 0;
    for (const step of steps) {
      if (step.action === "create") {
        await insertGuide(tx, userId, step.placeId!, step.values);
        created += 1;
      } else if (step.action === "update") {
        await updateGuide(tx, userId, step.existingId!, step.placeId!, step.values);
        updated += 1;
      }
    }
    const requestClosed = requestId ? await completeRequest(tx, userId, requestId) : false;
    return { created, updated, requestClosed };
  });
}
