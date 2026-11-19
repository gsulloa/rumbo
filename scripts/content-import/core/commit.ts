import { routeNestingErrorMessage } from "../../../src/db/route-nesting.ts";
import { audioDurationSeconds, uploadAudio } from "./audio.ts";
import type { ScriptDb } from "./db.ts";
import { ImportError } from "./errors.ts";
import {
  insertGuide,
  insertPlace,
  insertRoute,
  replaceRouteItems,
  updateGuide,
  updatePlace,
  updateRoute,
  upsertGuideAudio,
} from "./repo.ts";
import type { DbSnapshot, ImportPlan } from "./types.ts";

export type CommitDeps = {
  db: ScriptDb;
  userId: string;
  blobToken: string | null;
  log: (line: string) => void;
};

export type CommitSummary = {
  places: number;
  guides: number;
  routes: number;
  uploads: number;
  reused: number;
  failed: { kind: "place" | "guide" | "route"; slug: string; message: string } | null;
};

function errorMessage(err: unknown): string {
  return routeNestingErrorMessage(err) ?? (err instanceof Error ? err.message : String(err));
}

export async function commitPlan(
  plan: ImportPlan,
  snapshot: DbSnapshot,
  deps: CommitDeps,
): Promise<CommitSummary> {
  const { db, userId, log } = deps;
  const summary: CommitSummary = { places: 0, guides: 0, routes: 0, uploads: 0, reused: 0, failed: null };
  const placeIds = new Map(snapshot.places.map((p) => [p.slug, p.id]));
  const routeIds = new Map(snapshot.routes.map((r) => [r.slug, r.id]));

  let current: { kind: "place" | "guide" | "route"; slug: string } = { kind: "place", slug: "" };
  try {
    for (const step of plan.places) {
      if (step.action === "unchanged" || step.action === "invalid") continue;
      current = { kind: "place", slug: step.slug };
      const id = await db.transaction(async (tx) => {
        if (step.action === "create") return insertPlace(tx, userId, step.values);
        await updatePlace(tx, userId, step.existingId!, step.values, { adopt: step.action === "adopt" });
        return step.existingId!;
      });
      placeIds.set(step.slug, id);
      summary.places++;
      log(`ok lugar ${step.slug} (${step.action})`);
    }

    for (const step of plan.guides) {
      if (step.action === "invalid" || step.action === "stale") continue;
      current = { kind: "guide", slug: step.slug };
      const uploads = step.audio.filter((a) => a.action === "upload");
      if (step.action === "unchanged" && uploads.length === 0) {
        summary.reused += step.audio.filter((a) => a.action === "reuse").length;
        continue;
      }
      const placeId = placeIds.get(step.values.placeSlug);
      if (!placeId) {
        throw new ImportError("write", `No se resolvió el lugar '${step.values.placeSlug}'`);
      }

      const uploaded: { variant: "long" | "short"; url: string; durationSeconds: number; bytes: number; sha256: string }[] = [];
      for (const a of uploads) {
        if (!deps.blobToken) throw new ImportError("config", "Falta BLOB_READ_WRITE_TOKEN");
        const durationSeconds = await audioDurationSeconds(a.path);
        const { url } = await uploadAudio(a.path, a.pathname!, deps.blobToken);
        uploaded.push({ variant: a.variant, url, durationSeconds, bytes: a.bytes!, sha256: a.sha256! });
        summary.uploads++;
        log(`ok audio ${step.slug}/${a.variant} -> ${a.pathname}`);
      }

      await db.transaction(async (tx) => {
        let guideId = step.existingId;
        if (step.action === "create") {
          guideId = await insertGuide(tx, userId, placeId, step.values);
        } else if (step.action !== "unchanged") {
          await updateGuide(tx, userId, step.existingId!, placeId, step.values);
        }
        for (const u of uploaded) {
          await upsertGuideAudio(tx, guideId!, { ...u, contentVersion: step.values.contentVersion });
        }
      });
      summary.reused += step.audio.filter((a) => a.action === "reuse").length;
      if (step.action !== "unchanged") summary.guides++;
      log(`ok guía ${step.slug} (${step.action})`);
    }

    for (const step of plan.routes) {
      if (step.action === "unchanged" || step.action === "invalid") continue;
      current = { kind: "route", slug: step.slug };
      const id = await db.transaction(async (tx) => {
        const routeId =
          step.action === "create"
            ? await insertRoute(tx, userId, step.values)
            : (await updateRoute(tx, userId, step.existingId!, step.values), step.existingId!);
        if (step.action === "create" || step.changed.includes("items")) {
          const items = step.values.items.map((item) => {
            if ("place" in item) {
              const placeId = placeIds.get(item.place);
              if (!placeId) throw new ImportError("write", `No se resolvió el lugar '${item.place}'`);
              return { placeId, childRouteId: null };
            }
            const childRouteId = routeIds.get(item.route);
            if (!childRouteId) throw new ImportError("write", `No se resolvió la ruta '${item.route}'`);
            return { placeId: null, childRouteId };
          });
          await replaceRouteItems(tx, routeId, items);
        }
        return routeId;
      });
      routeIds.set(step.slug, id);
      summary.routes++;
      log(`ok ruta ${step.slug} (${step.action})`);
    }
  } catch (err) {
    summary.failed = { ...current, message: errorMessage(err) };
  }
  return summary;
}
