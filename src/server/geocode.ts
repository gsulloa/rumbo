import "server-only";
import { cacheLife } from "next/cache";
import {
  NOMINATIM_MIN_INTERVAL_MS,
  NOMINATIM_REFERER,
  NOMINATIM_USER_AGENT,
  buildNominatimUrl,
  parseNominatim,
  type GeocodeResult,
} from "@/lib/geocode";
import { createSerialThrottle } from "@/lib/serial-throttle";

export class GeocodeUpstreamError extends Error {
  readonly code: "rate-limited" | "unavailable";
  constructor(code: "rate-limited" | "unavailable") {
    super(`Nominatim ${code}`);
    this.name = "GeocodeUpstreamError";
    this.code = code;
  }
}

// Política de Nominatim: máx. 1 req/s. Throttle serial por instancia.
const throttle = createSerialThrottle({ minIntervalMs: NOMINATIM_MIN_INTERVAL_MS });

export async function searchNominatim(normalizedQ: string): Promise<GeocodeResult[]> {
  "use cache";
  // Depende SOLO de normalizedQ: no lee sesión, cookies ni headers (datos públicos de OSM).
  // Los errores se lanzan (no se devuelven) para que no queden cacheados.
  const results = await throttle(async () => {
    const url = buildNominatimUrl(normalizedQ);
    console.info("[geocode] nominatim request", { q: normalizedQ });
    let res: Response;
    try {
      res = await fetch(url, {
        headers: {
          "User-Agent": NOMINATIM_USER_AGENT,
          Referer: NOMINATIM_REFERER,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new GeocodeUpstreamError("unavailable");
    }
    if (res.status === 429) throw new GeocodeUpstreamError("rate-limited");
    if (!res.ok) throw new GeocodeUpstreamError("unavailable");
    try {
      return parseNominatim(await res.json());
    } catch {
      throw new GeocodeUpstreamError("unavailable");
    }
  });
  // Una sola llamada a cacheLife por invocación. Sin resultados: caché corta (puede ser un nombre mal escrito o un fallo transitorio de Nominatim).
  if (results.length === 0) cacheLife("minutes");
  else cacheLife("weeks");
  return results;
}
