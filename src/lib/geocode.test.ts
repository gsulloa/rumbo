import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildNominatimUrl, normalizeQuery, parseNominatim } from "./geocode.ts";

const segovia = {
  osm_type: "relation",
  osm_id: 340361,
  lat: "40.9481",
  lon: "-4.1184",
  name: "Segovia",
  display_name: "Segovia, Castilla y León, España",
  boundingbox: ["40.9200", "40.9800", "-4.1700", "-4.0700"],
  address: { country: "España" },
};

describe("normalizeQuery", () => {
  it("normaliza espacios y mayúsculas", () => {
    assert.equal(normalizeQuery("  Segovia  "), "segovia");
    assert.equal(
      normalizeQuery("San   Lorenzo\tde  El Escorial"),
      "san lorenzo de el escorial",
    );
  });
  it("rechaza largos inválidos", () => {
    assert.equal(normalizeQuery("ab"), null);
    assert.equal(normalizeQuery("a".repeat(101)), null);
    assert.equal(normalizeQuery("   "), null);
  });
});

describe("buildNominatimUrl", () => {
  it("arma los parámetros", () => {
    const u = new URL(buildNominatimUrl("segovia"));
    assert.equal(u.host, "nominatim.openstreetmap.org");
    assert.equal(u.pathname, "/search");
    assert.equal(u.searchParams.get("format"), "jsonv2");
    assert.equal(u.searchParams.get("limit"), "5");
    assert.equal(u.searchParams.get("accept-language"), "es");
    assert.equal(u.searchParams.get("featuretype"), "settlement");
    assert.equal(u.searchParams.get("addressdetails"), "1");
    assert.equal(new URL(buildNominatimUrl("são paulo")).searchParams.get("q"), "são paulo");
  });
});

describe("parseNominatim", () => {
  it("convierte boundingbox a [west, south, east, north]", () => {
    const [r] = parseNominatim([segovia]);
    assert.deepEqual(r.bbox, [-4.17, 40.92, -4.07, 40.98]);
    assert.deepEqual(r.center, { lat: 40.9481, lng: -4.1184 });
    assert.equal(r.country, "España");
    assert.equal(r.osmType, "relation");
  });
  it("descarta inválidos", () => {
    assert.equal(parseNominatim([segovia, { ...segovia, lat: "x" }]).length, 1);
  });
  it("entradas no array devuelven []", () => {
    assert.deepEqual(parseNominatim({}), []);
    assert.deepEqual(parseNominatim(null), []);
    assert.deepEqual(parseNominatim([]), []);
  });
  it("usa display_name si falta name", () => {
    const { name: _n, ...rest } = segovia;
    void _n;
    assert.equal(parseNominatim([rest])[0].name, "Segovia");
  });
  it("recorta a 5", () => {
    assert.equal(parseNominatim(Array.from({ length: 7 }, () => segovia)).length, 5);
  });
});
