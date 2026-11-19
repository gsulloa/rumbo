import { z } from "zod";
import {
  countWords,
  parseWith,
  slugSchema,
  sourcesSchema,
  type ParseResult,
} from "./common.ts";

const scriptSchema = z.strictObject({
  long: z.string().refine(
    (t) => {
      const n = countWords(t);
      return n >= 250 && n <= 700;
    },
    { error: "script.long debe tener entre 250 y 700 palabras (objetivo 300–550)" },
  ),
  short: z
    .string()
    .refine(
      (t) => {
        const n = countWords(t);
        return n >= 80 && n <= 250;
      },
      { error: "script.short debe tener entre 80 y 250 palabras (objetivo 45–90 s)" },
    )
    .optional(),
});

const audioSchema = z.strictObject({
  long: z.literal("audio-long.mp3").optional(),
  short: z.literal("audio-short.mp3").optional(),
});

const metadataSchema = z.strictObject({
  generatedBy: z.string().min(1).max(120),
  generatedAt: z.iso.datetime({ offset: true }),
});

export const guideContentSchema = z.strictObject({
  schemaVersion: z.literal(1),
  slug: slugSchema,
  placeSlug: slugSchema,
  language: z.literal("es"),
  title: z.string().min(1).max(120),
  summary: z.string().min(1).max(280),
  body: z.string().min(200).max(8000),
  script: scriptSchema,
  audio: audioSchema.optional(),
  contentVersion: z.number().int().min(1),
  sources: sourcesSchema,
  metadata: metadataSchema,
});

export type GuideContent = z.infer<typeof guideContentSchema>;

export function parseGuideContent(
  data: unknown,
  file = "guide.es.json",
): ParseResult<GuideContent> {
  return parseWith(guideContentSchema, data, file);
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of Object.keys(obj).sort()) {
    if (obj[key] === undefined) continue;
    parts.push(`${JSON.stringify(key)}:${canonicalJson(obj[key])}`);
  }
  return `{${parts.join(",")}}`;
}

export async function contentHash(guide: GuideContent): Promise<string> {
  const rest: Record<string, unknown> = { ...guide };
  delete rest.audio;
  const bytes = new TextEncoder().encode(canonicalJson(rest));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
