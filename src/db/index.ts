import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

type Db = ReturnType<typeof createDb>;

function createDb() {
  // DATABASE_URL_APP (rol restringido rumbo_app, #82) tiene prioridad. Sin ella, DATABASE_URL (rol dueño), como antes.
  const url = process.env.DATABASE_URL_APP || process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL no está definida (ni DATABASE_URL_APP). Copia .env.example a .env.local o ejecuta `vercel env pull`. / DATABASE_URL is not set.",
    );
  }
  return drizzle(neon(url), { schema });
}

let _db: Db | undefined;

/**
 * Cliente Drizzle perezoso (HTTP). No se evalúa al importar el módulo,
 * así `next build` funciona sin base de datos provisionada.
 */
export function getDb(): Db {
  return (_db ??= createDb());
}
