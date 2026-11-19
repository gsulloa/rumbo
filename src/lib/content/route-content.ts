import { z } from "zod";
import { parseWith, slugSchema, type ParseResult } from "./common.ts";

const routeItemSchema = z
  .strictObject({
    place: slugSchema.optional(),
    route: slugSchema.optional(),
  })
  .refine((i) => (i.place === undefined) !== (i.route === undefined), {
    error: "Cada ítem debe tener exactamente uno de 'place' o 'route'",
  });

export const routeContentSchema = z.strictObject({
  schemaVersion: z.literal(1),
  slug: slugSchema,
  name: z.string().min(1).max(120),
  description: z.string().min(1).max(500).optional(),
  items: z
    .array(routeItemSchema)
    .min(1, { error: "La ruta necesita al menos un ítem" }),
});

export type RouteContent = z.infer<typeof routeContentSchema>;
export type RouteItemContent = RouteContent["items"][number];

export function parseRouteContent(
  data: unknown,
  file = "route.json",
): ParseResult<RouteContent> {
  return parseWith(routeContentSchema, data, file);
}
