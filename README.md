# Rumbo

App web personal (mobile-first, PWA) para descubrir lugares, planificar rutas y recorrerlas escuchando audioguías pregeneradas. Login con Google; catálogo compartido y biblioteca, viajes y visitas por usuario. Objetivo de coste cero.

## Stack

- Next.js 16 (App Router, `src/`, Turbopack), React 19, TypeScript, Node 24
- Tailwind CSS 4 y shadcn/ui
- Neon Postgres + Drizzle ORM (driver HTTP) y zod
- Neon Auth (Google) con `@neon/auth`
- Deploy en Vercel Hobby
- MapLibre GL JS + OpenFreeMap (mapas) y Vercel Blob (audio)

Más detalle y límites de la capa gratuita en [`docs/architecture.md`](docs/architecture.md).

## Puesta en marcha

```bash
nvm use                      # Node 24
pnpm install
cp .env.example .env.local   # o bien: vercel env pull .env.local
pnpm dev                     # http://localhost:3000
```

Con el proyecto enlazado a Vercel, `vercel env pull .env.local` trae `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `NEON_AUTH_BASE_URL` y `NEON_AUTH_COOKIE_SECRET` (este último también se genera con `openssl rand -base64 32`). Las rutas protegidas requieren configurar estas variables.

Crear Neon, Neon Auth y Vercel desde cero: [`docs/deploy.md`](docs/deploy.md).

## Scripts

| Script | Descripción |
|---|---|
| `pnpm dev` | Servidor de desarrollo |
| `pnpm build` / `pnpm start` | Build y servidor de producción |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | `next typegen` + `tsc --noEmit` |
| `pnpm test` | Tests unitarios (`node --test`) |
| `pnpm check` | lint + typecheck + test + build |
| `pnpm db:generate` | Genera migraciones SQL con drizzle-kit |
| `pnpm db:migrate` | Aplica las migraciones (usa `DATABASE_URL_UNPOOLED`) |
| `pnpm db:studio` | Drizzle Studio |

## Publicación y contenido de demostración

El historial de desarrollo se ha reescrito para conservar su evolución sin las guías,
audios retirados ni planes internos. Los hashes y las firmas originales cambian. Las conversaciones, PRs y referencias de GitHub del repositorio privado original
no se importan a este repositorio público.
Los fixtures de pruebas son sintéticos; no representan una guía turística real.
El audio offline requiere descarga previa; los mapas no se descargan para uso offline.

## Licencia y fuentes externas

Código bajo [MIT](LICENSE), copyright 2026 Gabriel Ulloa.
La licencia no concede derechos sobre contenido obtenido de servicios externos.
Véase [NOTICE.md](NOTICE.md) para los fixtures, audio de prueba y atribuciones.
