import { z } from "zod";

export const SLUG_REGEX = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const slugSchema = z.string().max(80).regex(SLUG_REGEX, {
  error: "Slug inválido: solo minúsculas, números y guiones (kebab-case)",
});

export const httpsUrlSchema = z.url({
  protocol: /^https$/,
  error: "Debe ser una URL https",
});

export const isoDateSchema = z.iso.date({
  error: "Fecha inválida (formato AAAA-MM-DD)",
});

export const sourceSchema = z.strictObject({
  title: z.string().min(1).max(200),
  url: httpsUrlSchema,
  accessedAt: isoDateSchema,
  license: z.string().min(1).max(80).optional(),
});

export type SourceContent = z.infer<typeof sourceSchema>;

export const sourcesSchema = z
  .array(sourceSchema)
  .min(1, { error: "Se requiere al menos una fuente" });

export type ContentError = { file: string; path: string; message: string };

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: ContentError[] };

const esLocale = z.locales.es();

export function parseWith<T>(
  schema: z.ZodType<T>,
  data: unknown,
  file: string,
): ParseResult<T> {
  const result = schema.safeParse(data, { error: esLocale.localeError });
  if (result.success) return { ok: true, value: result.data };
  return {
    ok: false,
    errors: result.error.issues.map((issue) => ({
      file,
      path: issue.path.map(String).join("."),
      message: issue.message,
    })),
  };
}

export function formatContentErrors(errors: ContentError[]): string {
  return errors
    .map((e) => `${e.file} › ${e.path || "(raíz)"}: ${e.message}`)
    .join("\n");
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function hasNoDuplicates(values: string[]): boolean {
  return new Set(values).size === values.length;
}
