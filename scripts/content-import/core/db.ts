// Cliente de DB del CLI: postgres.js (TCP) + drizzle. No usa `src/db/index.ts` (neon-http, server-only).
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../../../src/db/schema.ts";
import { ImportError } from "./errors.ts";

export type ScriptDb = ReturnType<typeof drizzle<typeof schema>>;

export function scriptDatabaseUrl(env: Record<string, string | undefined>): string {
  const url = env.DATABASE_URL_UNPOOLED || env.DATABASE_URL;
  if (!url) {
    throw new ImportError(
      "config",
      "Falta DATABASE_URL (o DATABASE_URL_UNPOOLED). Define la variable o corre `vercel env pull .env.local`.",
    );
  }
  return url;
}

/** `host:puerto/base`, sin credenciales. */
export function describeDatabase(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname}:${u.port || "5432"}${u.pathname}`;
  } catch {
    return "(URL de base de datos inválida)";
  }
}

export function connectScriptDb(url: string): { db: ScriptDb; close: () => Promise<void> } {
  const parsed = new URL(url);
  const sslmode = parsed.searchParams.get("sslmode");
  const useSsl =
    (sslmode !== null && sslmode !== "disable") || parsed.hostname.endsWith(".neon.tech");
  parsed.searchParams.delete("sslmode");
  parsed.searchParams.delete("channel_binding");

  const client = postgres(parsed.toString(), {
    max: 1,
    prepare: false,
    onnotice: () => {},
    connect_timeout: 15,
    ssl: useSsl ? "require" : false,
  });
  return { db: drizzle(client, { schema }), close: () => client.end({ timeout: 5 }) };
}
