// Seguridad de la carpeta que escribe el agente para una unidad `route`: árbol cerrado, sin symlinks,
// tamaños acotados. El contenido lo valida de nuevo `apply-route` (fuera del sandbox).
import { lstat, readdir, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { SLUG_REGEX, formatContentErrors } from "../../../src/lib/content/common.ts";
import { parseRouteContent } from "../../../src/lib/content/route-content.ts";
import { ROUTE_MAX_NEW_PLACES } from "../../../src/lib/route-requests.ts";

const MAX_FILE_BYTES = 256 * 1024;

type Check<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export async function checkRouteDir(
  agentDir: string,
  unitId: string,
  routeSlug: string,
): Promise<Check<{ dir: string; newPlaceSlugs: string[] }>> {
  const routesRoot = path.join(agentDir, "routes");
  const dir = path.join(routesRoot, unitId);

  for (const [p, label] of [
    [routesRoot, "routes/"],
    [dir, `routes/${unitId}/`],
  ] as const) {
    try {
      const st = await lstat(p);
      if (st.isSymbolicLink() || !st.isDirectory()) {
        return { ok: false, error: `${label} no es un directorio real` };
      }
    } catch {
      return { ok: false, error: `no existe ${label}` };
    }
  }
  try {
    if ((await realpath(dir)) !== path.join(await realpath(routesRoot), unitId)) {
      return { ok: false, error: `routes/${unitId}/ está fuera de routes/` };
    }
  } catch {
    return { ok: false, error: `no se pudo resolver routes/${unitId}/` };
  }

  const checkFile = async (abs: string, rel: string): Promise<string | null> => {
    try {
      const st = await lstat(abs);
      if (st.isSymbolicLink() || !st.isFile()) return `${rel} no es un archivo regular`;
      if (st.size > MAX_FILE_BYTES) return `${rel} supera 256 KiB`;
    } catch {
      return `falta ${rel}`;
    }
    return null;
  };

  const top = await readdir(dir, { withFileTypes: true });
  for (const e of top) {
    const ok = (e.name === "route.json" && e.isFile()) || (e.name === "places" && e.isDirectory());
    if (!ok) return { ok: false, error: `entrada inesperada en la carpeta de la ruta: ${e.name}` };
  }
  const routeErr = await checkFile(path.join(dir, "route.json"), "route.json");
  if (routeErr) return { ok: false, error: routeErr };

  const newPlaceSlugs: string[] = [];
  if (top.some((e) => e.name === "places")) {
    const placesDir = path.join(dir, "places");
    const folders = await readdir(placesDir, { withFileTypes: true });
    for (const f of folders) {
      const rel = `places/${f.name}`;
      if (!f.isDirectory() || !SLUG_REGEX.test(f.name)) {
        return { ok: false, error: `entrada inesperada: ${rel}` };
      }
      newPlaceSlugs.push(f.name);
      const inner = await readdir(path.join(placesDir, f.name), { withFileTypes: true });
      for (const e of inner) {
        const ok = e.isFile() && (e.name === "place.json" || e.name === "guide.es.json");
        if (!ok) return { ok: false, error: `entrada inesperada: ${rel}/${e.name}` };
      }
      for (const name of ["place.json", "guide.es.json"]) {
        const err = await checkFile(path.join(placesDir, f.name, name), `${rel}/${name}`);
        if (err) return { ok: false, error: err };
      }
    }
    if (newPlaceSlugs.length > ROUTE_MAX_NEW_PLACES) {
      return { ok: false, error: `más de ${ROUTE_MAX_NEW_PLACES} lugares nuevos` };
    }
  }

  let data: unknown;
  try {
    data = JSON.parse(await readFile(path.join(dir, "route.json"), "utf8"));
  } catch {
    return { ok: false, error: "route.json no es JSON válido" };
  }
  const parsed = parseRouteContent(data, "route.json");
  if (!parsed.ok) return { ok: false, error: formatContentErrors(parsed.errors) };
  if (parsed.value.slug !== routeSlug) {
    return {
      ok: false,
      error: `route.json: slug ${parsed.value.slug} no coincide con el resultado ${routeSlug}`,
    };
  }
  return { ok: true, dir, newPlaceSlugs: newPlaceSlugs.sort() };
}
