// Placeholder del schema de dominio de Rumbo.
// Las tablas (places, routes, audio guides, visits) llegan con la issue de orquestación del MVP.
// Convención: cada tabla lleva `user_id uuid not null` → `neon_auth.user(id)` on delete cascade
// (ver src/db/neon-auth.ts y docs/architecture.md#modelo-de-datos).
export {};
