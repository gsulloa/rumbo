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
  guide: null,
  guideId: null,
});

describe("orderCandidates", () => {
  it("respeta guide, stops y backfill aunque la cola venga mezclada, e ignora audio", () => {
    const q: QueueOutput = {
      requests: [req(1, "stops", "b"), req(2, "audio", "x"), req(3, "guide", "a", "nota")],
      gaps: { placesWithoutGuide: [place("c")] },
    };
    const out = orderCandidates(q);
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
    const out = orderCandidates(q);
    assert.equal(out.length, 1);
    assert.equal(out[0].kind, "stops");
  });

  it("acepta gaps null", () => {
    assert.deepEqual(orderCandidates({ requests: [], gaps: null }), []);
  });
});

describe("parseQueueOutput", () => {
  it("rechaza un objeto sin requests", () => {
    assert.throws(() => parseQueueOutput({ gaps: null }), /queue/);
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
});
