# Deploy y configuración

Guía para crear desde cero la infraestructura de Rumbo (Neon + Neon Auth + Vercel) y dejar `.env.local` listo. Todo en capas gratuitas. Rumbo usa la **misma región que moneytor**.

## 1. Resumen

- Vercel Hobby, proyecto `rumbo` (repo `gsulloa/rumbo`), funciones en `fra1`.
- Neon: proyecto **nuevo** `rumbo` en `aws-eu-central-1` (Frankfurt), con Neon Auth habilitado.
- Variables (Production, Preview y Development): `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET`.

## 2. Proyecto en Vercel

1. <https://vercel.com/new> → importa `gsulloa/rumbo` en tu cuenta personal (Hobby no admite repos de organizaciones). Framework: Next.js; build y output por defecto.
2. Project → Settings → General → **Node.js Version: 24.x**.
3. En local, con la CLI (`pnpm dlx vercel@latest` o `vercel` si está instalada): `vercel link` → elige el proyecto `rumbo`. Crea `.vercel/` (gitignored).
4. El primer deploy puede fallar en runtime hasta completar los pasos 3–5 (el build sí pasa sin variables).

## 3. Base de datos Neon

Opción recomendada (como moneytor): **Vercel → Project `rumbo` → Storage → Create Database → Neon (Serverless Postgres)**.

1. Región: **AWS Europe Central 1 (Frankfurt)** — `aws-eu-central-1`. Debe coincidir con `vercel.json` (`fra1`).
2. Nombre: `rumbo`. Plan: Free.
3. Conecta la base al proyecto `rumbo` para los entornos Production, Preview y Development. Vercel crea `DATABASE_URL` (pooled) y `DATABASE_URL_UNPOOLED` (directa) automáticamente.
4. Alternativa: crear el proyecto en <https://console.neon.tech> (misma región) y cargar a mano en Vercel → Settings → Environment Variables la connection string *pooled* como `DATABASE_URL` y la *direct* como `DATABASE_URL_UNPOOLED`.
5. Comprueba en Neon Console → proyecto → Settings → Compute: tamaño mínimo 0,25 CU y *Scale to zero* activo (5 min).

## 4. Neon Auth con Google

1. Neon Console → proyecto `rumbo` → rama de producción → **Auth** → **Enable Neon Auth**. Crea el schema `neon_auth` en la misma base.
2. Copia la **Auth URL** (forma `https://ep-xxxx.neonauth.eu-central-1.aws.neon.tech/neondb/auth`) → variable `NEON_AUTH_BASE_URL`.
3. Genera el secreto de la cookie: `openssl rand -base64 32` → variable `NEON_AUTH_COOKIE_SECRET` (mínimo 32 caracteres).
4. Carga ambas en Vercel → Settings → Environment Variables (Production, Preview y Development).
5. **Google**: viene habilitado con credenciales compartidas de Neon, suficiente para desarrollo. Para producción, credenciales propias:
   1. [Google Cloud Console](https://console.cloud.google.com) → proyecto `rumbo`.
   2. **Google Auth Platform → Branding:** nombre `Rumbo`, correos de asistencia y desarrollador. Sin logo (obliga a verificar la marca).
   3. **Audience:** External, en **Testing**, con tu cuenta Google (y una segunda para probar aislamiento) como *test users*.
   4. **Data access:** `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`.
   5. **Clients → Create client** → Web application `rumbo-neon-auth`:
      - Authorized JavaScript origins: `https://<dominio-de-produccion>.vercel.app` y `http://localhost:3000`.
      - Authorized redirect URIs: `<NEON_AUTH_BASE_URL>/callback/google` (cópiala del diálogo de Neon; **no** es la URL de la app).
   6. Neon Console → Auth → OAuth providers → Google → Configure → pega Client ID y Secret. Desaparece el badge *Shared credentials*. El secreto nunca va al repo.
6. **Trusted domains:** Auth → Configuration → Domains → agrega `https://<dominio-de-produccion>.vercel.app` (con `https://`, sin barra final). `localhost` ya viene aprobado. Para previews, el comodín del proyecto (p. ej. `https://rumbo-*-<scope>.vercel.app`), nunca `*.vercel.app`. Un origen faltante da `INVALID_ORIGIN`.
7. Fuentes: <https://neon.com/docs/auth/guides/setup-oauth> y <https://neon.com/docs/auth/guides/configure-domains>.

## 5. `.env.local` para desarrollo

```bash
vercel env pull .env.local          # entorno development
```

O copia `.env.example` a `.env.local` y rellena las 4 variables a mano. Nunca commitees `.env.local` (está en `.gitignore`).

## 6. Región

`vercel.json` → `"regions": ["fra1"]` ↔ Neon `aws-eu-central-1`. Verifica en Vercel → Settings → Functions → Function Region (`fra1`) o en el header `x-vercel-id` (`fra1::`). Equivalencias en [`architecture.md`](architecture.md#región-de-vercel-y-neon).

## 7. Migraciones

Las migraciones están en `drizzle/` (8 tablas de dominio + trigger de anidamiento). Requiere Neon Auth habilitado (las FK apuntan a `neon_auth.user`).

**Dev** (primera vez, cuando exista la base de Neon):

1. `.env.local` con la rama de desarrollo.
2. `pnpm db:migrate`.
3. `psql "$DATABASE_URL_UNPOOLED" -c '\dt public.*'` debe listar 8 tablas.
4. `psql "$DATABASE_URL_UNPOOLED" -v ON_ERROR_STOP=1 -v u1=<tu id> -v u2=<tu id u otro> -f scripts/db/verify-schema.sql` (hace `ROLLBACK`, no deja datos).

**Producción:**

1. `vercel env pull .env.local --environment=production`.
2. Comprueba que el host de `DATABASE_URL_UNPOOLED` es la rama de producción.
3. `pnpm db:migrate`.
4. Borra o restaura `.env.local` si apunta a producción.

Aplica la migración en producción **antes** de mergear RB-3, RB-6, RB-8, RB-12 o RB-13.

Nunca ejecutes `scripts/db/local-neon-auth-stub.sql` contra Neon (solo para Postgres local).

## 8. Smoke test

- [ ] 1. Ventana privada → `/` redirige a `/mapa` y de ahí a `/auth/sign-in`.
- [ ] 2. `/manifest.webmanifest`, `/icon.svg` y `/apple-icon` responden 200 sin redirigir.
- [ ] 3. "Continuar con Google" → consentimiento (muestra **Rumbo** con credenciales propias) → vuelve a `/mapa` con "Hola, <nombre>." y tu nombre/correo en la cabecera.
- [ ] 4. Bottom nav en móvil: Mapa, Lugares y Rutas navegan y marcan la activa.
- [ ] 5. "Cerrar sesión" vuelve a `/auth/sign-in`; `/mapa` vuelve a pedir login.
- [ ] 6. `curl -sI https://<dominio>/auth/sign-in` muestra `x-content-type-options`, `referrer-policy`, `x-frame-options: DENY`, `content-security-policy: frame-ancestors 'none'` y `permissions-policy` con `geolocation=(self)`.
- [ ] 7. Instalar la PWA en el móvil ("Añadir a pantalla de inicio"): abre en `/mapa` a pantalla completa.

## 9. Monitorear el consumo

- **Neon:** Monitoring (compute vuelve a *Idle* tras ~5 min) y Usage (CU-h frente a 100/mes, storage frente al límite del plan).
- **Vercel:** Usage → Fluid Active CPU (4 h), Function Invocations (1M), Image Optimization (debe ser 0) y, cuando exista, Blob (storage y data transfer).
- Revisión mensual.
