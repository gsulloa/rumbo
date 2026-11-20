import { z } from "zod";
import {
  hasNoDuplicates,
  httpsUrlSchema,
  parseWith,
  slugSchema,
  sourcesSchema,
  type ParseResult,
} from "./common.ts";

export const PLACE_CATEGORIES = [
  "iglesia",
  "museo",
  "plaza",
  "edificio-historico",
  "mirador",
  "parque",
  "mercado",
  "monumento",
  "barrio",
  "puerta-muralla",
  "puente",
  "sinagoga",
  "mezquita",
] as const;

export type PlaceCategory = (typeof PLACE_CATEGORIES)[number];

const locationSchema = z
  .strictObject({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  })
  .refine((l) => !(l.lat === 0 && l.lng === 0), {
    error: "Coordenadas 0,0 no válidas (probablemente faltan)",
  });

const photoSchema = z.strictObject({
  url: httpsUrlSchema,
  credit: z.string().min(1).max(200),
  license: z.string().min(1).max(80),
});

const osmSchema = z.strictObject({
  type: z.enum(["node", "way", "relation"]),
  id: z.number().int().positive(),
});

export const placeContentSchema = z.strictObject({
  schemaVersion: z.literal(1),
  slug: slugSchema,
  name: z.string().min(1).max(120),
  summary: z.string().min(1).max(200),
  location: locationSchema,
  address: z.string().min(1).max(200).optional(),
  city: z.string().min(1).max(80),
  country: z.string().regex(/^[A-Z]{2}$/, {
    error: "País: código ISO 3166-1 alfa-2 en mayúsculas (p. ej. ES)",
  }),
  categories: z
    .array(z.enum(PLACE_CATEGORIES))
    .min(1)
    .refine(hasNoDuplicates, { error: "Categorías repetidas" }),
  estimatedVisitMinutes: z.number().int().min(5).max(240),
  photos: z.array(photoSchema).optional(),
  sources: sourcesSchema,
  osm: osmSchema.optional(),
  wikidata: z.string().regex(/^Q[1-9]\d*$/, { error: "Wikidata: QID tipo Q1192737" }).optional(),
});

export type PlaceContent = z.infer<typeof placeContentSchema>;

export function parsePlaceContent(
  data: unknown,
  file = "place.json",
): ParseResult<PlaceContent> {
  return parseWith(placeContentSchema, data, file);
}
