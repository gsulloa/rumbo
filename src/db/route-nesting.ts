// Códigos SQLSTATE propios de los triggers `route_items_nesting` (drizzle/0001_route_constraints.sql)
// y de propiedad (drizzle/0002_owner_checks.sql, vigentes según drizzle/0007_global_catalog.sql).
// Puro: sin `server-only` ni acceso a la DB (lo usan CLIs y server actions).
export const ROUTE_NESTING_ERROR_CODES = {
  childHasChildren: "RB001",
  parentIsChild: "RB002",
  differentOwner: "RB003",
  ownerMismatch: "RB004",
} as const;

/** Mensaje en español si `err` (o su cadena `.cause`) trae un error de anidamiento o de propiedad; si no, null. */
export function routeNestingErrorMessage(err: unknown): string | null {
  let current: unknown = err;
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth++) {
    const { code, constraint, cause } = current as {
      code?: unknown;
      constraint?: unknown;
      cause?: unknown;
    };
    if (typeof code === "string") {
      switch (code) {
        case ROUTE_NESTING_ERROR_CODES.childHasChildren:
          return "Esa ruta ya contiene otras rutas; solo se permite un nivel de anidamiento.";
        case ROUTE_NESTING_ERROR_CODES.parentIsChild:
          return "Esta ruta ya está dentro de otra ruta; no puede contener rutas.";
        case ROUTE_NESTING_ERROR_CODES.differentOwner:
          return "Esa ruta no es tuya o es una ruta curada; solo puedes anidar rutas propias.";
        case ROUTE_NESTING_ERROR_CODES.ownerMismatch:
          return "Uno de los elementos pertenece a otro usuario.";
        case "23514":
          if (constraint === "route_items_not_self") {
            return "Una ruta no puede contenerse a sí misma.";
          }
      }
    }
    current = cause;
  }
  return null;
}
