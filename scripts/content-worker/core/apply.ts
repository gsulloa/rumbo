import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  SLUG_REGEX,
  type ContentError,
} from "../../../src/lib/content/common.ts";
import {
  contentHash,
  parseGuideContent,
  type GuideContent,
} from "../../../src/lib/content/guide-content.ts";
import { GUIDE_FIELDS, changedFields, guideValuesFromContent } from "../../content-import/core/plan.ts";
import type { DbGuide, DbSnapshot, GuideValues } from "../../content-import/core/types.ts";
import { assertOutsideRepo } from "./workdir.ts";

export type ApplyInput = { file: string; guide: GuideContent; hash: string };
export type ApplyAction = "create" | "update" | "unchanged" | "stale" | "invalid";
export type ApplyStep = {
  file: string;
  slug: string;
  action: ApplyAction;
  existingId: string | null;
  placeId: string | null;
  changed: string[];
  values: GuideValues;
  error: string | null;
  forced: boolean;
};

export function planGuideApply(
  inputs: ApplyInput[],
  db: Pick<DbSnapshot, "places" | "guides">,
  opts: { force: boolean },
): { steps: ApplyStep[]; blocking: boolean } {
  const inputSlugs = new Set(inputs.map((i) => i.guide.slug));
  const steps: ApplyStep[] = [];
  const seen = new Set<string>();

  for (const input of inputs) {
    const { guide, hash, file } = input;
    const values = guideValuesFromContent(guide, hash);
    const existing: DbGuide | undefined = db.guides.find((g) => g.slug === guide.slug);
    const place = db.places.find((p) => p.slug === guide.placeSlug);
    const base: ApplyStep = {
      file,
      slug: guide.slug,
      action: "invalid",
      existingId: existing?.id ?? null,
      placeId: place?.id ?? null,
      changed: [],
      values,
      error: null,
      forced: false,
    };
    const invalid = (error: string): void => {
      steps.push({ ...base, action: "invalid", error });
    };
    const isStop = guide.stop !== undefined;

    // 1. Slug repetido en el lote.
    if (seen.has(guide.slug)) {
      invalid(`Slug repetido en los archivos: '${guide.slug}'`);
      continue;
    }
    seen.add(guide.slug);

    // 2. Lugar.
    if (!place) {
      invalid(`No existe el lugar '${guide.placeSlug}' en tu biblioteca`);
      continue;
    }

    // 3. Convención de slug.
    if (!isStop) {
      const expected = `${guide.placeSlug}-${guide.language}`;
      if (!existing && guide.slug !== expected) {
        invalid(`El slug de la guía general debe ser '${expected}'`);
        continue;
      }
    } else {
      const prefix = `${guide.placeSlug}-`;
      const suffix = `-${guide.language}`;
      const middle =
        guide.slug.startsWith(prefix) && guide.slug.endsWith(suffix)
          ? guide.slug.slice(prefix.length, guide.slug.length - suffix.length)
          : "";
      if (!SLUG_REGEX.test(middle)) {
        invalid(`El slug de un punto interno debe ser '${guide.placeSlug}-<punto>-${guide.language}'`);
        continue;
      }
    }

    // 4. Guía existente en otro lugar.
    if (existing && existing.placeId !== place.id) {
      invalid(`La guía '${guide.slug}' pertenece a otro lugar`);
      continue;
    }

    // 5. Guía general duplicada.
    if (!isStop) {
      const otherDb = db.guides.find(
        (g) =>
          g.placeId === place.id &&
          g.language === guide.language &&
          g.stopPosition === null &&
          g.id !== existing?.id &&
          !inputSlugs.has(g.slug),
      );
      const otherInput = inputs.find(
        (o) =>
          o !== input &&
          o.guide.stop === undefined &&
          o.guide.placeSlug === guide.placeSlug &&
          o.guide.language === guide.language,
      );
      const other = otherDb?.slug ?? otherInput?.guide.slug;
      if (other) {
        invalid(`El lugar ya tiene una guía general: '${other}'`);
        continue;
      }
    }

    // 6. Orden repetido.
    if (isStop) {
      const order = guide.stop!.order;
      const clashDb = db.guides.find(
        (g) =>
          g.placeId === place.id &&
          g.language === guide.language &&
          g.stopPosition === order &&
          g.slug !== guide.slug &&
          !inputSlugs.has(g.slug),
      );
      const clashInput = inputs.find(
        (o) =>
          o !== input &&
          o.guide.placeSlug === guide.placeSlug &&
          o.guide.language === guide.language &&
          o.guide.stop?.order === order,
      );
      const other = clashDb?.slug ?? clashInput?.guide.slug;
      if (other) {
        invalid(`Orden ${order} repetido con '${other}'`);
        continue;
      }
    }

    if (!existing) {
      steps.push({ ...base, action: "create" });
      continue;
    }

    // 7. Stale.
    if (values.contentVersion < existing.contentVersion) {
      const note = `contentVersion ${values.contentVersion} < ${existing.contentVersion} en la DB`;
      if (opts.force) {
        const changed = changedFields(values, existing, [...GUIDE_FIELDS]).sort();
        steps.push({ ...base, action: "update", changed, error: note, forced: true });
      } else {
        steps.push({ ...base, action: "stale", error: note });
      }
      continue;
    }

    // 8. Guion cambiado sin subir la versión.
    const scriptChanged =
      values.scriptLong !== existing.scriptLong || values.scriptShort !== existing.scriptShort;
    if (scriptChanged && values.contentVersion <= existing.contentVersion) {
      invalid(`Cambió el guion: sube contentVersion a ${existing.contentVersion + 1}`);
      continue;
    }

    // 9. Acción final.
    // Solo cambia el hash (p. ej. `metadata` de un `asContent` de `show`): el contenido es el mismo.
    const changed = changedFields(values, existing, [...GUIDE_FIELDS]).sort();
    const metadataOnly = changed.length === 1 && changed[0] === "contentHash";
    steps.push({
      ...base,
      action: changed.length === 0 || metadataOnly ? "unchanged" : "update",
      changed: metadataOnly ? [] : changed,
    });
  }

  return {
    steps,
    blocking: steps.some((s) => s.action === "invalid" || s.action === "stale"),
  };
}

export async function readGuideFiles(
  files: string[],
  repoRoot: string,
): Promise<{ ok: true; inputs: ApplyInput[] } | { ok: false; errors: ContentError[] }> {
  const inputs: ApplyInput[] = [];
  const errors: ContentError[] = [];
  for (const file of files) {
    const abs = path.resolve(file);
    assertOutsideRepo(abs, repoRoot);
    let data: unknown;
    try {
      data = JSON.parse(await readFile(abs, "utf8"));
    } catch (err) {
      errors.push({
        file,
        path: "",
        message: `JSON inválido: ${err instanceof Error ? err.message : String(err)}`,
      });
      continue;
    }
    const parsed = parseGuideContent(data, file);
    if (!parsed.ok) {
      errors.push(...parsed.errors);
      continue;
    }
    inputs.push({ file: abs, guide: parsed.value, hash: await contentHash(parsed.value) });
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, inputs };
}
