# Rumbo

App web personal (mobile-first, PWA) para descubrir lugares, planificar rutas y recorrerlas escuchando audioguías pregeneradas. Login con Google; cada usuario ve solo sus datos. Objetivo de coste cero.

## Stack

- Next.js 16 (App Router, `src/`, Turbopack), React 19, TypeScript, Node 24
- Tailwind CSS 4 y shadcn/ui
- Neon Postgres + Drizzle ORM (driver HTTP) y zod
- Neon Auth (Google) con `@neon/auth`
- Deploy en Vercel Hobby
- Planificado: MapLibre GL JS + OpenFreeMap (mapas) y Vercel Blob (audio)

Más detalle y límites de la capa gratuita en [`docs/architecture.md`](docs/architecture.md).

## Puesta en marcha

```bash
nvm use                      # Node 24
pnpm install
cp .env.example .env.local   # o bien: vercel env pull .env.local
pnpm dev                     # http://localhost:3000
```

Con el proyecto enlazado a Vercel, `vercel env pull .env.local` trae `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `NEON_AUTH_BASE_URL` y `NEON_AUTH_COOKIE_SECRET` (este último también se genera con `openssl rand -base64 32`). Sin esas variables `pnpm build` y `pnpm check` pasan, pero las rutas protegidas responden error hasta configurarlas.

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
