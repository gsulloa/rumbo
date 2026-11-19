import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderErrors, renderPlan } from "./render.ts";
import type { ImportPlan, PlaceValues, GuideValues } from "./types.ts";

const pv = {} as PlaceValues;
const gv = {} as GuideValues;

function plan(orphans: ImportPlan["orphans"]): ImportPlan {
  return {
    places: [{ kind: "place", slug: "mi-lugar", action: "create", existingId: null, changed: [], values: pv, error: null }],
    guides: [{
      kind: "guide", slug: "mi-guia", action: "update", existingId: "g", existingPlaceId: "p",
      changed: ["body"], values: gv, error: null, forced: false,
      audio: [{ variant: "long", action: "upload", path: "x", sha256: "a", bytes: 1, pathname: "audio/x" }],
    }],
    routes: [],
    orphans,
    blocking: false,
  };
}

describe("render", () => {
  it("tabla con encabezados, fila de guía y dry-run", () => {
    const out = renderPlan(plan(null), { commit: false, skipAudio: false });
    for (const h of ["tipo", "slug", "acción", "cambios", "audio"]) assert.ok(out.includes(h));
    assert.match(out, /guía\s+mi-guia\s+update\s+body\s+long:upload/);
    assert.ok(out.includes("Dry-run: no se escribió nada. Usa --commit para escribir."));
    assert.ok(!out.includes("no se borran"));
  });

  it("no muestra dry-run con --commit y lista huérfanos", () => {
    const out = renderPlan(plan({ places: ["viejo"], guides: [], routes: [] }), { commit: true, skipAudio: false });
    assert.ok(!out.includes("Dry-run"));
    assert.ok(out.includes("En la DB y no en content/ (no se borran):"));
    assert.ok(out.includes("viejo"));
  });

  it("renderErrors", () => {
    const out = renderErrors([{ file: "content/places/x/place.json", path: "location.lat", message: "malo" }]);
    assert.ok(out.includes("content/places/x/place.json › location.lat: malo"));
    assert.ok(out.includes("No se escribió nada."));
  });
});
