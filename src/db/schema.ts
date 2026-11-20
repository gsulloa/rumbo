// Schema de dominio de Rumbo (10 tablas en `public`).
//
// Convenciones:
// - Catálogo común (lo escribe solo el worker/importador; lo lee todo usuario autenticado):
//   `places`, `guides`, `guide_audios` y `routes` con `user_id NULL` (rutas curadas) + sus `route_items`.
//   Estas tablas NO llevan `user_id` (salvo `routes`, nullable).
// - Personal (aislado por usuario, `user_id` → `neon_auth.user(id)` on delete cascade):
//   `user_places` (biblioteca), `routes` con `user_id`, `trips`, `trip_items`, `visits`, `content_requests`.
//   Las tablas hijas (`route_items`, `trip_items`) heredan el dueño del padre.
// - `neon_auth.user` NO se exporta desde aquí (ver src/db/neon-auth.ts): la gestiona Neon Auth.
// - Los únicos `(route_id, position)` y `(trip_id, position)` y el trigger de anidamiento de
//   rutas viven en `drizzle/0001_route_constraints.sql`. No declararlos aquí: Drizzle no
//   soporta `deferrable` en `unique()`.
// - Los triggers vigentes (anidamiento RB001-RB003, propiedad RB004) están en
//   `drizzle/0007_global_catalog.sql`.
// - guides.stop_position: NULL = guía general (única por lugar e idioma); >= 1 = punto interno (#53).
// - content_requests (#67): solicitudes de contenido; abierta única por (place_id, kind) (#80).
//   kind route (#84): place_id opcional, route_brief y route_id; trigger vigente en drizzle/0009_route_requests.sql
// - Rol de la app `rumbo_app` (#82): GRANTs y RLS de routes/route_items en drizzle/0008_app_role.sql.
//   No declarar políticas en Drizzle. Toda tabla nueva necesita su GRANT explícito en la migración
//   que la crea (SELECT ya llega por ALTER DEFAULT PRIVILEGES; INSERT/UPDATE/DELETE no).
// - origin = 'wikipedia' exige wikidata_id (QID); único global parcial (wikidata_id) (#49, #80).
import { relations, sql } from "drizzle-orm";
import {
  bigint,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { RouteBrief } from "../lib/route-requests.ts";
import { neonAuthUser } from "./neon-auth";

const id = () => uuid("id").primaryKey().defaultRandom();
const userId = () =>
  uuid("user_id")
    .notNull()
    .references(() => neonAuthUser.id, { onDelete: "cascade" });
const timestamps = () => ({
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/** [west, south, east, north] en grados WGS84. No cruza el antimeridiano. */
export type Bbox = [west: number, south: number, east: number, north: number];
export type PlaceSource = { title: string; url: string; license?: string; accessedAt?: string };
export type PlacePhoto = { url: string; credit?: string; license?: string };
export type OsmTags = Record<string, string>;

export const placeOrigin = pgEnum("place_origin", ["curated", "osm", "wikipedia"]);
export const osmType = pgEnum("osm_type", ["node", "way", "relation"]);
export const audioVariant = pgEnum("audio_variant", ["long", "short"]);
export const visitStatus = pgEnum("visit_status", ["visited", "skipped"]);
export const contentRequestKind = pgEnum("content_request_kind", ["guide", "stops", "audio", "route"]);
export const contentRequestStatus = pgEnum("content_request_status", [
  "pending",
  "in_progress",
  "done",
  "failed",
]);

export const places = pgTable(
  "places",
  {
    id: id(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    summary: text("summary"),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    address: text("address"),
    city: text("city"),
    // ISO 3166-1 alfa-2, en mayúsculas.
    country: text("country"),
    categories: text("categories").array().notNull().default(sql`'{}'::text[]`),
    sources: jsonb("sources").$type<PlaceSource[]>().notNull().default(sql`'[]'::jsonb`),
    photos: jsonb("photos").$type<PlacePhoto[]>().notNull().default(sql`'[]'::jsonb`),
    estimatedVisitMinutes: integer("estimated_visit_minutes").notNull().default(30),
    origin: placeOrigin("origin").notNull().default("curated"),
    osmType: osmType("osm_type"),
    osmId: bigint("osm_id", { mode: "number" }),
    osmTags: jsonb("osm_tags").$type<OsmTags>(),
    // QID de Wikidata (p. ej. "Q1192737"). Clave de dedupe de los lugares guardados desde Wikipedia (#49).
    wikidataId: text("wikidata_id"),
    ...timestamps(),
  },
  (t) => [
    unique("places_slug_unique").on(t.slug),
    uniqueIndex("places_osm_unique")
      .on(t.osmType, t.osmId)
      .where(sql`${t.osmId} is not null`),
    uniqueIndex("places_wikidata_unique")
      .on(t.wikidataId)
      .where(sql`${t.wikidataId} is not null`),
    index("places_lat_lng_idx").on(t.lat, t.lng),
    check("places_lat_range", sql`${t.lat} between -90 and 90`),
    check("places_lng_range", sql`${t.lng} between -180 and 180`),
    check("places_visit_minutes_range", sql`${t.estimatedVisitMinutes} between 1 and 600`),
    check("places_slug_format", sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
    check("places_osm_origin", sql`${t.origin} <> 'osm' or ${t.osmId} is not null`),
    check("places_osm_pair", sql`(${t.osmType} is null) = (${t.osmId} is null)`),
    check("places_wikidata_format", sql`${t.wikidataId} ~ '^Q[1-9][0-9]*$'`),
    // ::text: evita usar el valor nuevo del enum en la misma transacción que lo crea (ver 0003).
    check(
      "places_wikipedia_origin",
      sql`${t.origin}::text <> 'wikipedia' or ${t.wikidataId} is not null`,
    ),
  ],
);

export const userPlaces = pgTable(
  "user_places",
  {
    userId: userId(),
    placeId: uuid("place_id")
      .notNull()
      .references(() => places.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "user_places_pk", columns: [t.userId, t.placeId] })],
);

export const guides = pgTable(
  "guides",
  {
    id: id(),
    placeId: uuid("place_id")
      .notNull()
      .references(() => places.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    language: text("language").notNull().default("es"),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    body: text("body").notNull(),
    scriptLong: text("script_long").notNull(),
    scriptShort: text("script_short"),
    sources: jsonb("sources").$type<PlaceSource[]>().notNull().default(sql`'[]'::jsonb`),
    contentVersion: integer("content_version").notNull().default(1),
    contentHash: text("content_hash").notNull(),
    // NULL = guía general; >= 1 = punto interno (orden recomendado) (#53).
    stopPosition: integer("stop_position"),
    ...timestamps(),
  },
  (t) => [
    unique("guides_slug_unique").on(t.slug),
    uniqueIndex("guides_place_language_overview_unique")
      .on(t.placeId, t.language)
      .where(sql`${t.stopPosition} is null`),
    check("guides_stop_position_min", sql`${t.stopPosition} >= 1`),
    index("guides_place_idx").on(t.placeId),
    check("guides_content_version_min", sql`${t.contentVersion} >= 1`),
    check("guides_slug_format", sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
  ],
);

export const guideAudios = pgTable(
  "guide_audios",
  {
    id: id(),
    guideId: uuid("guide_id")
      .notNull()
      .references(() => guides.id, { onDelete: "cascade" }),
    variant: audioVariant("variant").notNull(),
    url: text("url").notNull(),
    durationSeconds: integer("duration_seconds").notNull(),
    bytes: integer("bytes").notNull(),
    sha256: text("sha256").notNull(),
    contentVersion: integer("content_version").notNull().default(1),
    ...timestamps(),
  },
  (t) => [
    unique("guide_audios_guide_variant_unique").on(t.guideId, t.variant),
    check("guide_audios_content_version_min", sql`${t.contentVersion} >= 1`),
  ],
);

export const routes = pgTable(
  "routes",
  {
    id: id(),
    // NULL = ruta curada del catálogo (solo worker/importador); con valor = ruta propia.
    userId: uuid("user_id").references(() => neonAuthUser.id, { onDelete: "cascade" }),
    slug: text("slug"),
    name: text("name").notNull(),
    description: text("description"),
    walkingSpeedKmh: doublePrecision("walking_speed_kmh").notNull().default(4.5),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("routes_slug_unique")
      .on(t.slug)
      .where(sql`${t.slug} is not null`),
    index("routes_user_updated_idx").on(t.userId, t.updatedAt),
    check("routes_slug_format", sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
    check("routes_catalog_slug", sql`(${t.userId} is null) = (${t.slug} is not null)`),
  ],
);

export const routeItems = pgTable(
  "route_items",
  {
    id: id(),
    routeId: uuid("route_id")
      .notNull()
      .references(() => routes.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    placeId: uuid("place_id").references(() => places.id, { onDelete: "restrict" }),
    childRouteId: uuid("child_route_id").references(() => routes.id, { onDelete: "restrict" }),
    ...timestamps(),
  },
  (t) => [
    // (route_id, position) único DIFERIDO en drizzle/0001_route_constraints.sql
    check("route_items_one_target", sql`num_nonnulls(${t.placeId}, ${t.childRouteId}) = 1`),
    check("route_items_not_self", sql`${t.childRouteId} is distinct from ${t.routeId}`),
    check("route_items_position_min", sql`${t.position} >= 0`),
    unique("route_items_route_place_unique").on(t.routeId, t.placeId),
    unique("route_items_route_child_unique").on(t.routeId, t.childRouteId),
    index("route_items_child_route_idx").on(t.childRouteId),
  ],
);

export const trips = pgTable(
  "trips",
  {
    id: id(),
    userId: userId(),
    name: text("name").notNull(),
    destinationName: text("destination_name").notNull(),
    destinationLat: doublePrecision("destination_lat").notNull(),
    destinationLng: doublePrecision("destination_lng").notNull(),
    destinationBbox: jsonb("destination_bbox").$type<Bbox>(),
    availableMinutes: integer("available_minutes").notNull().default(240),
    startLat: doublePrecision("start_lat"),
    startLng: doublePrecision("start_lng"),
    walkingSpeedKmh: doublePrecision("walking_speed_kmh").notNull().default(4.5),
    plannedTotalMinutes: integer("planned_total_minutes"),
    currentPlaceId: uuid("current_place_id").references(() => places.id, {
      onDelete: "set null",
    }),
    ...timestamps(),
  },
  (t) => [
    index("trips_user_updated_idx").on(t.userId, t.updatedAt),
    check("trips_available_minutes_positive", sql`${t.availableMinutes} > 0`),
    check("trips_destination_lat_range", sql`${t.destinationLat} between -90 and 90`),
    check("trips_destination_lng_range", sql`${t.destinationLng} between -180 and 180`),
    check("trips_start_lat_range", sql`${t.startLat} between -90 and 90`),
    check("trips_start_lng_range", sql`${t.startLng} between -180 and 180`),
  ],
);

export const tripItems = pgTable(
  "trip_items",
  {
    id: id(),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    placeId: uuid("place_id").references(() => places.id, { onDelete: "restrict" }),
    routeId: uuid("route_id").references(() => routes.id, { onDelete: "restrict" }),
    ...timestamps(),
  },
  (t) => [
    // (trip_id, position) único DIFERIDO en drizzle/0001_route_constraints.sql
    check("trip_items_one_target", sql`num_nonnulls(${t.placeId}, ${t.routeId}) = 1`),
    check("trip_items_position_min", sql`${t.position} >= 0`),
    unique("trip_items_trip_place_unique").on(t.tripId, t.placeId),
    unique("trip_items_trip_route_unique").on(t.tripId, t.routeId),
    index("trip_items_route_idx").on(t.routeId),
  ],
);

export const visits = pgTable(
  "visits",
  {
    id: id(),
    userId: userId(),
    placeId: uuid("place_id")
      .notNull()
      .references(() => places.id, { onDelete: "restrict" }),
    tripId: uuid("trip_id").references(() => trips.id, { onDelete: "set null" }),
    status: visitStatus("status").notNull().default("visited"),
    visitedAt: timestamp("visited_at", { withTimezone: true }).notNull().defaultNow(),
    notes: text("notes"),
    ...timestamps(),
  },
  (t) => [index("visits_user_place_idx").on(t.userId, t.placeId)],
);

export const contentRequests = pgTable(
  "content_requests",
  {
    id: id(),
    userId: userId(),
    kind: contentRequestKind("kind").notNull(),
    // Obligatorio salvo en route (lugar de partida opcional, #84).
    placeId: uuid("place_id").references(() => places.id, { onDelete: "cascade" }),
    guideId: uuid("guide_id").references(() => guides.id, { onDelete: "cascade" }),
    // Resultado de una solicitud route: ruta curada creada por el worker (#85).
    routeId: uuid("route_id").references(() => routes.id, { onDelete: "set null" }),
    routeBrief: jsonb("route_brief").$type<RouteBrief>(),
    note: text("note"),
    status: contentRequestStatus("status").notNull().default("pending"),
    error: text("error"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("content_requests_open_place_unique")
      .on(t.placeId, t.kind)
      .where(sql`${t.kind} in ('guide', 'stops') and ${t.status} in ('pending', 'in_progress')`),
    uniqueIndex("content_requests_open_audio_unique")
      .on(t.guideId)
      .where(sql`${t.kind} = 'audio' and ${t.status} in ('pending', 'in_progress')`),
    index("content_requests_user_created_idx").on(t.userId, t.createdAt),
    check("content_requests_audio_guide", sql`(${t.kind} = 'audio') = (${t.guideId} is not null)`),
    check("content_requests_note_length", sql`char_length(${t.note}) <= 500`),
    check("content_requests_error_length", sql`char_length(${t.error}) <= 2000`),
    check("content_requests_place_required", sql`${t.kind}::text = 'route' or ${t.placeId} is not null`),
    check("content_requests_route_brief", sql`(${t.kind}::text = 'route') = (${t.routeBrief} is not null)`),
    check(
      "content_requests_route_note",
      sql`${t.kind}::text <> 'route' or coalesce(char_length(btrim(${t.note})), 0) >= 10`,
    ),
    check("content_requests_route_result", sql`${t.routeId} is null or ${t.kind}::text = 'route'`),
    check(
      "content_requests_route_brief_shape",
      sql`jsonb_typeof(${t.routeBrief}) = 'object' and octet_length(${t.routeBrief}::text) <= 4000`,
    ),
  ],
);

export const placesRelations = relations(places, ({ many }) => ({
  guides: many(guides),
  userPlaces: many(userPlaces),
  visits: many(visits),
  contentRequests: many(contentRequests),
}));

export const userPlacesRelations = relations(userPlaces, ({ one }) => ({
  place: one(places, { fields: [userPlaces.placeId], references: [places.id] }),
}));

export const guidesRelations = relations(guides, ({ one, many }) => ({
  place: one(places, { fields: [guides.placeId], references: [places.id] }),
  audios: many(guideAudios),
}));

export const guideAudiosRelations = relations(guideAudios, ({ one }) => ({
  guide: one(guides, { fields: [guideAudios.guideId], references: [guides.id] }),
}));

export const routesRelations = relations(routes, ({ many }) => ({
  items: many(routeItems, { relationName: "route_items_route" }),
  usedIn: many(routeItems, { relationName: "route_items_child" }),
}));

export const routeItemsRelations = relations(routeItems, ({ one }) => ({
  route: one(routes, {
    fields: [routeItems.routeId],
    references: [routes.id],
    relationName: "route_items_route",
  }),
  childRoute: one(routes, {
    fields: [routeItems.childRouteId],
    references: [routes.id],
    relationName: "route_items_child",
  }),
  place: one(places, { fields: [routeItems.placeId], references: [places.id] }),
}));

export const tripsRelations = relations(trips, ({ one, many }) => ({
  items: many(tripItems),
  currentPlace: one(places, { fields: [trips.currentPlaceId], references: [places.id] }),
  visits: many(visits),
}));

export const tripItemsRelations = relations(tripItems, ({ one }) => ({
  trip: one(trips, { fields: [tripItems.tripId], references: [trips.id] }),
  place: one(places, { fields: [tripItems.placeId], references: [places.id] }),
  route: one(routes, { fields: [tripItems.routeId], references: [routes.id] }),
}));

export const visitsRelations = relations(visits, ({ one }) => ({
  place: one(places, { fields: [visits.placeId], references: [places.id] }),
  trip: one(trips, { fields: [visits.tripId], references: [trips.id] }),
}));

export const contentRequestsRelations = relations(contentRequests, ({ one }) => ({
  place: one(places, { fields: [contentRequests.placeId], references: [places.id] }),
  guide: one(guides, { fields: [contentRequests.guideId], references: [guides.id] }),
  route: one(routes, { fields: [contentRequests.routeId], references: [routes.id] }),
}));

export type Place = typeof places.$inferSelect;
export type NewPlace = typeof places.$inferInsert;
export type UserPlace = typeof userPlaces.$inferSelect;
export type Guide = typeof guides.$inferSelect;
export type NewGuide = typeof guides.$inferInsert;
export type GuideAudio = typeof guideAudios.$inferSelect;
export type NewGuideAudio = typeof guideAudios.$inferInsert;
export type Route = typeof routes.$inferSelect;
export type NewRoute = typeof routes.$inferInsert;
export type RouteItem = typeof routeItems.$inferSelect;
export type NewRouteItem = typeof routeItems.$inferInsert;
export type Trip = typeof trips.$inferSelect;
export type NewTrip = typeof trips.$inferInsert;
export type TripItem = typeof tripItems.$inferSelect;
export type NewTripItem = typeof tripItems.$inferInsert;
export type Visit = typeof visits.$inferSelect;
export type NewVisit = typeof visits.$inferInsert;
export type PlaceOrigin = (typeof placeOrigin.enumValues)[number];
export type OsmType = (typeof osmType.enumValues)[number];
export type AudioVariant = (typeof audioVariant.enumValues)[number];
export type VisitStatus = (typeof visitStatus.enumValues)[number];
export type ContentRequest = typeof contentRequests.$inferSelect;
export type NewContentRequest = typeof contentRequests.$inferInsert;
export type ContentRequestKind = (typeof contentRequestKind.enumValues)[number];
export type ContentRequestStatus = (typeof contentRequestStatus.enumValues)[number];
