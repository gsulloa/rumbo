import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { QueuePlace } from "../../content-worker/core/types.ts";
import {
  agentQueueJson,
  orderCandidates,
  parseQueueOutput,
  type AgentUnit,
  type QueueOutput,
} from "./units.ts";

const place = (slug: string): QueuePlace => ({
  slug,
  name: slug,
  city: null,
  country: null,
  lat: 0,
  lng: 0,
  origin: "curated",
  categories: [],
  wikidataId: null,
  osm: null,
});
const req = (
  n: number,
  kind: "guide" | "stops" | "audio",
  slug: string,
  note: string | null = null,
) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  kind,
  status: "pending" as const,
  note,
  createdAt: "2026-01-01T00:00:00Z",
  claimedAt: null,
  place: place(slug),
  brief: null,
  guide: null,
  guideId: null,
});
const brief = {
  area: { name: "Alicante", center: { lat: 38.345, lng: -0.481 }, bbox: [-0.52, 38.32, -0.44, 38.37] as [number, number, number, number] },
  durationMinutes: 240 as const,
  mode: "walk" as const,
  theme: null,
};
const routeReq = (n: number, startSlug: string | null = null) => ({
  ...req(n, "guide", "x", "Ruta de medio día por el casco antiguo"),
  kind: "route" as const,
  place: startSlug ? place(startSlug) : null,
  brief,
});

describe("orderCandidates", () => {
  it("respeta guide, stops y backfill aunque la cola venga mezclada, e ignora audio", () => {
    const q: QueueOutput = {
      requests: [req(1, "stops", "b"), req(2, "audio", "x"), req(3, "guide", "a", "nota")],
      gaps: { placesWithoutGuide: [place("c")] },
    };
    const out = orderCandidates(q, { maxRoutes: 1 });
    assert.deepEqual(
      out.map((c) => [c.kind, c.placeSlug]),
      [
        ["guide", "a"],
        ["stops", "b"],
        ["backfill", "c"],
      ],
    );
    assert.equal(out[0].note, "nota");
    assert.equal(out[2].requestId, null);
  });

  it("deduplica por lugar: gana el stops sobre el backfill", () => {
    const q: QueueOutput = {
      requests: [req(1, "stops", "a")],
      gaps: { placesWithoutGuide: [place("a")] },
    };
    const out = orderCandidates(q, { maxRoutes: 1 });
    assert.equal(out.length, 1);
    assert.equal(out[0].kind, "stops");
  });

  it("pone route tras stops y antes del backfill, y respeta maxRoutes", () => {
    const q: QueueOutput = {
      requests: [routeReq(4, "inicio"), routeReq(5), req(1, "stops", "b"), req(3, "guide", "a")],
      gaps: { placesWithoutGuide: [place("c")] },
    };
    const out = orderCandidates(q, { maxRoutes: 1 });
    assert.deepEqual(
      out.map((c) => c.kind),
      ["guide", "stops", "route", "backfill"],
    );
    const r = out[2];
    assert.equal(r.kind === "route" ? r.startPlaceSlug : null, "inicio");
    assert.equal(orderCandidates(q, { maxRoutes: 0 }).some((c) => c.kind === "route"), false);
    assert.equal(orderCandidates(q, { maxRoutes: 2 }).filter((c) => c.kind === "route").length, 2);
  });

  it("acepta gaps null", () => {
    assert.deepEqual(orderCandidates({ requests: [], gaps: null }, { maxRoutes: 1 }), []);
  });
});

describe("parseQueueOutput", () => {
  it("rechaza un objeto sin requests", () => {
    assert.throws(() => parseQueueOutput({ gaps: null }), /queue/);
  });
  it("rechaza una route sin brief", () => {
    assert.throws(
      () => parseQueueOutput({ requests: [{ ...routeReq(1), brief: null }], gaps: null }),
      /brief/,
    );
  });
  it("acepta una route con place null", () => {
    const out = parseQueueOutput({ requests: [routeReq(1)], gaps: null });
    assert.equal(out.requests[0].place, null);
  });
  it("acepta una salida válida", () => {
    const out = parseQueueOutput({ requests: [req(1, "guide", "a")], gaps: null });
    assert.equal(out.requests.length, 1);
  });
});

describe("agentQueueJson", () => {
  it("no contiene requestId", () => {
    const units: AgentUnit[] = [
      {
        unitId: "u1",
        kind: "guide",
        requestId: "11111111-1111-4111-8111-111111111111",
        placeSlug: "a",
        note: null,
      },
    ];
    const json = JSON.stringify(agentQueueJson(units, { date: "2026-01-01", maxGuides: 3 }));
    assert.ok(!json.includes("11111111"));
    assert.ok(!json.includes("requestId"));
    assert.ok(json.includes("places/a.json"));
  });
  it("la unidad route no incluye requestId y trae catalogFile y outDir", () => {
    const units: AgentUnit[] = [
      {
        unitId: "u2",
        kind: "route",
        requestId: "22222222-2222-4222-8222-222222222222",
        placeSlug: null,
        note: "Ruta de medio día",
        brief,
        startPlaceSlug: null,
      },
    ];
    const json = JSON.stringify(agentQueueJson(units, { date: "2026-01-01", maxGuides: 3 }));
    assert.ok(!json.includes("22222222"));
    assert.ok(json.includes("catalog/u2.json"));
    assert.ok(json.includes("routes/u2/"));
  });
});
