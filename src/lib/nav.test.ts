import { test } from "node:test";
import assert from "node:assert/strict";
import { isActivePath } from "./nav.ts";

test("isActivePath: misma ruta y subrutas", () => {
  assert.equal(isActivePath("/rutas", "/rutas"), true);
  assert.equal(isActivePath("/rutas/123", "/rutas"), true);
});

test("isActivePath: prefijo sin barra no cuenta", () => {
  assert.equal(isActivePath("/rutasx", "/rutas"), false);
  assert.equal(isActivePath("/mapa", "/rutas"), false);
});

test("isActivePath: pathname null (fallback de Suspense)", () => {
  assert.equal(isActivePath(null, "/mapa"), false);
});
