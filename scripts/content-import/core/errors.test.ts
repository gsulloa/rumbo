import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ImportError, errorText } from "./errors.ts";

describe("errorText", () => {
  it("devuelve el mensaje de la causa si existe", () => {
    assert.equal(errorText(new Error("outer", { cause: new Error("inner") })), "inner");
  });

  it("devuelve el mensaje propio sin causa", () => {
    assert.equal(errorText(new Error("solo")), "solo");
  });

  it("ignora una causa con mensaje vacío", () => {
    assert.equal(errorText(new Error("outer", { cause: new Error("") })), "outer");
  });

  it("devuelve el mensaje de un ImportError", () => {
    assert.equal(errorText(new ImportError("invalid", "malo")), "malo");
  });

  it("convierte valores que no son Error", () => {
    assert.equal(errorText("texto"), "texto");
    assert.equal(errorText(42), "42");
  });
});
