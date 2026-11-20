import { test } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";

// Lee el literal del matcher (Next exige que sea estático) y des-escapa `\\` → `\`.
const src = readFileSync(new URL("../proxy.ts", import.meta.url), "utf8");
const matcher = /matcher:\s*\[\s*"((?:[^"\\]|\\.)+)"/.exec(src)?.[1]?.replace(/\\\\/g, "\\");

test("matcher del proxy: exclusiones ancladas", async () => {
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage ??= AsyncLocalStorage;
  const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server.js");
  assert.ok(matcher, "no se encontró el matcher en src/proxy.ts");
  const runs = (p: string) =>
    unstable_doesMiddlewareMatch({ config: { matcher }, url: `http://localhost${p}` });

  const protegidas = [
    "/mapa",
    "/viajes",
    "/auth/sign-in",
    "/api/geocode",
    "/offlinefoo",
    "/offline/x",
    "/sw.jsx",
    "/sw.json",
    "/apple-icon-x",
    "/icon.svgx",
    "/favicon.icox",
  ];
  const excluidas = [
    "/sw.js",
    "/offline",
    "/icons/icon.svg",
    "/icons/icon-maskable.svg",
    "/apple-icon",
    "/icon.svg",
    "/favicon.ico",
    "/manifest.webmanifest",
    "/_next/static/chunks/a.js",
    "/_next/image",
  ];
  for (const p of protegidas) assert.equal(runs(p), true, p);
  for (const p of excluidas) assert.equal(runs(p), false, p);
});
