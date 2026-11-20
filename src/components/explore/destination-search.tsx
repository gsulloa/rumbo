"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { History, Loader2, MapPin, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  CURATED_DESTINATIONS,
  RECENT_DESTINATIONS_KEY,
  parseRecentDestinations,
  pushRecentDestination,
  toExploreDestination,
} from "@/lib/destinations";
import {
  GEOCODE_RATE_LIMIT_COOLDOWN_MS,
  geocodeErrorMessage,
  normalizeQuery,
  type GeocodeResult,
} from "@/lib/geocode";
import type { DestinationSearchProps, ExploreDestination } from "./types";

// Contrato (ver types.ts): llama `onSelect(destination)`; el explorer encuadra el bbox y
// guarda el destino en el borrador. Cambios al contrato: comentar en #2.

type Status = "idle" | "loading" | "done" | "error";

export function DestinationSearch({ onSelect }: DestinationSearchProps): ReactNode {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [recents, setRecents] = useState<ExploreDestination[]>([]);
  const memo = useRef(new Map<string, GeocodeResult[]>());
  const [coolingDown, setCoolingDown] = useState(false);
  const cooldownTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(cooldownTimer.current), []);

  function startCooldown() {
    setCoolingDown(true);
    clearTimeout(cooldownTimer.current);
    cooldownTimer.current = setTimeout(() => setCoolingDown(false), GEOCODE_RATE_LIMIT_COOLDOWN_MS);
  }

  // Se leen tras montar para evitar mismatch de hidratación.
  useEffect(() => {
    try {
      const stored = parseRecentDestinations(
        JSON.parse(localStorage.getItem(RECENT_DESTINATIONS_KEY) ?? "null"),
      );
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRecents(stored);
    } catch {
      // localStorage no disponible o JSON inválido: sin recientes.
    }
  }, []);

  function remember(d: ExploreDestination) {
    const next = pushRecentDestination(recents, d);
    setRecents(next);
    try {
      localStorage.setItem(RECENT_DESTINATIONS_KEY, JSON.stringify(next));
    } catch {
      // ignorar
    }
  }

  function choose(d: ExploreDestination) {
    const clean = toExploreDestination(d);
    onSelect(clean);
    remember(clean);
    setOpen(false);
  }

  function fail(message: string) {
    setError(message);
    setStatus("error");
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const q = normalizeQuery(query);
    if (!q) {
      fail(geocodeErrorMessage("invalid-query"));
      return;
    }
    if (status === "loading") return;
    const cached = memo.current.get(q);
    if (cached) {
      setError(null);
      setResults(cached);
      setStatus("done");
      return;
    }
    if (coolingDown) return;
    setError(null);
    setStatus("loading");
    try {
      const res = await fetch("/api/geocode?q=" + encodeURIComponent(q), {
        headers: { Accept: "application/json" },
      });
      if (res.redirected || !res.headers.get("content-type")?.includes("application/json")) {
        fail("Tu sesión expiró. Recarga la página para volver a entrar.");
        return;
      }
      if (!res.ok) {
        if (res.status === 429) startCooldown();
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        fail(body?.error ?? geocodeErrorMessage("unavailable"));
        return;
      }
      const body = (await res.json()) as { results: GeocodeResult[] };
      if (body.results.length > 0) memo.current.set(q, body.results);
      setResults(body.results);
      setStatus("done");
    } catch {
      fail(geocodeErrorMessage("unavailable"));
    }
  }

  if (!open) {
    return (
      <Button
        variant="outline"
        size="sm"
        className="bg-background shadow-sm"
        onClick={() => setOpen(true)}
      >
        <Search />
        Destino
      </Button>
    );
  }

  return (
    <div
      className="max-h-[60dvh] space-y-3 overflow-y-auto rounded-lg border bg-background p-3 shadow-sm"
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium">Elegir destino</h2>
        <Button variant="ghost" size="icon-sm" aria-label="Cerrar" onClick={() => setOpen(false)}>
          <X />
        </Button>
      </div>

      {/* Sin autocompletar: política de Nominatim. Sólo se busca al enviar. */}
      <form role="search" onSubmit={onSubmit} className="flex gap-2">
        <Input
          type="search"
          enterKeyHint="search"
          placeholder="Buscar ciudad o pueblo"
          aria-label="Buscar destino"
          maxLength={100}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button type="submit" size="sm" aria-label="Buscar" disabled={status === "loading"}>
          {status === "loading" ? <Loader2 className="animate-spin" /> : <Search />}
        </Button>
      </form>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {status === "done" &&
        (results.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No encontramos ese destino. Prueba con otro nombre.
          </p>
        ) : (
          <ul className="space-y-1">
            {results.map((r) => (
              <li key={`${r.osmType}-${r.osmId}`}>
                <Button
                  variant="ghost"
                  className="h-auto w-full justify-start gap-2 py-1.5 text-left"
                  onClick={() => choose(r)}
                >
                  <MapPin />
                  <span className="min-w-0 flex-1">
                    <span className="block">{r.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {r.displayName}
                    </span>
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        ))}

      {recents.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-xs font-medium text-muted-foreground">Recientes</h3>
          <div className="flex flex-wrap gap-1.5">
            {recents.map((d) => (
              <Button
                key={`${d.name}-${d.center.lat}-${d.center.lng}`}
                variant="secondary"
                size="xs"
                onClick={() => choose(d)}
              >
                <History />
                {d.name}
              </Button>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <h3 className="text-xs font-medium text-muted-foreground">Destinos sugeridos</h3>
        <div className="flex flex-wrap gap-1.5">
          {CURATED_DESTINATIONS.map((c) => (
            <Button
              key={c.id}
              variant="outline"
              size="xs"
              title={c.country}
              onClick={() => choose(toExploreDestination(c))}
            >
              {c.name}
            </Button>
          ))}
        </div>
      </div>

      <p className="text-[11px] text-muted-foreground">
        Búsqueda:{" "}
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          © OpenStreetMap contributors
        </a>{" "}
        / Nominatim
      </p>
    </div>
  );
}
