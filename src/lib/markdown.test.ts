import { test } from "node:test";
import assert from "node:assert/strict";
import { isExternalHref } from "./markdown.ts";

test("isExternalHref: http(s) es externo", () => {
  assert.equal(isExternalHref("https://es.wikipedia.org/x"), true);
  assert.equal(isExternalHref("HTTP://a.b"), true);
});

test("isExternalHref: relativos, mailto y vacíos no son externos", () => {
  assert.equal(isExternalHref("/lugares/catedral"), false);
  assert.equal(isExternalHref("#notas"), false);
  assert.equal(isExternalHref("mailto:a@b.c"), false);
  assert.equal(isExternalHref(undefined), false);
  assert.equal(isExternalHref(""), false);
});
