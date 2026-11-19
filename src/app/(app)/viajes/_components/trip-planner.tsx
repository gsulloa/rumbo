"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { TriangleAlert, WandSparkles } from "lucide-react";
import { toast } from "sonner";
import { createTripAction, updateTripAction } from "@/app/actions/trips";
import { formatMinutes } from "@/app/(app)/rutas/_components/format";
import { DestinationSearch } from "@/components/explore/destination-search";
import { LazyRumboMap } from "@/components/map/lazy-rumbo-map";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { FitTo, LatLng, MapLayer } from "@/lib/map-types";
import { moveItem } from "@/lib/route-editor";
import type { TripItemRef } from "@/lib/route-tree";
import type { TripDraftDestination } from "@/lib/trip-draft";
import {
  buildItinerary,
  itemKey,
  optimizeTrip,
  placesInBbox,
  routesInBbox,
} from "@/lib/trip-itinerary";
import type { TripEditorData } from "@/server/trips";
import { TripItineraryList } from "./trip-itinerary-list";

const MAX_LIBRARY_RESULTS = 50;
const fieldLabel = "text-sm font-medium";
const chip = "rounded-full border px-2 py-0.5 text-xs";
const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

export type TripPlannerInitial = {
  name: string;
  destination: TripDraftDestination | null;
  availableMinutes: number;
  start: LatLng | null;
  items: TripItemRef[];
};

export function TripPlanner({
  data,
  initial,
  tripId,
  onSaved,
  notice,
}: {
  data: TripEditorData;
  initial: TripPlannerInitial;
  tripId: string | null;
  onSaved?: () => void;
  notice?: string | null;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [name, setName] = useState(initial.name);
  const [destination, setDestination] = useState(initial.destination);
  const [availableMinutes, setAvailableMinutes] = useState(initial.availableMinutes);
  const [start, setStart] = useState(initial.start);
  const [items, setItems] = useState<TripItemRef[]>(initial.items);
  const [excluded, setExcluded] = useState<TripItemRef[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fit, setFit] = useState({ key: 0 });
  const [locating, setLocating] = useState(false);

  const bbox = destination?.bbox ?? null;
  const placesById = useMemo(() => new Map(data.places.map((p) => [p.id, p])), [data.places]);
  const routesById = useMemo(() => new Map(data.routes.map((r) => [r.id, r])), [data.routes]);
  const visiblePlaces = useMemo(() => placesInBbox(data.places, bbox), [data.places, bbox]);
  const availableRouteIds = useMemo(
    () => routesInBbox(data.routes, placesById, bbox),
    [data.routes, placesById, bbox],
  );
  const itinerary = useMemo(
    () => buildItinerary(items, data.routes, placesById, { start }),
    [items, data.routes, placesById, start],
  );
  const routeLine = useMemo(
    () => itinerary.stops.map((p) => ({ lat: p.lat, lng: p.lng })),
    [itinerary.stops],
  );
  const inTrip = useMemo(
    () => new Set(items.flatMap((i) => (i.kind === "place" ? [i.placeId] : []))),
    [items],
  );
  const used = useMemo(
    () => new Set([...items, ...excluded].map(itemKey)),
    [items, excluded],
  );
  const layers = useMemo<MapLayer[]>(() => {
    const toMarker = (p: (typeof visiblePlaces)[number]) => ({
      id: p.id,
      lat: p.lat,
      lng: p.lng,
      label: p.name,
      state: inTrip.has(p.id) ? ("selected" as const) : ("pending" as const),
    });
    return [
      { id: "guides", markers: visiblePlaces.filter((p) => p.hasGuide).map(toMarker) },
      {
        id: "no-guide",
        markers: visiblePlaces.filter((p) => !p.hasGuide).map(toMarker),
        style: { color: "#64748B" },
      },
    ];
  }, [visiblePlaces, inTrip]);
  const fitTo = useMemo<FitTo>(() => (bbox ? { bbox } : "markers"), [bbox]);
  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("es");
    const list = q
      ? visiblePlaces.filter((p) => p.name.toLocaleLowerCase("es").includes(q))
      : visiblePlaces;
    return list.slice(0, MAX_LIBRARY_RESULTS);
  }, [visiblePlaces, query]);
  const routeMinutes = (routeId: string) =>
    buildItinerary([{ kind: "route", routeId }], data.routes, placesById).totalMinutes;

  function addPlace(id: string) {
    if (used.has(itemKey({ kind: "place", placeId: id }))) {
      toast("Ya está en el viaje");
      return;
    }
    setItems((prev) => [...prev, { kind: "place", placeId: id }]);
  }

  function addRoute(routeId: string) {
    if (used.has(itemKey({ kind: "route", routeId }))) {
      toast("Ya está en el viaje");
      return;
    }
    setItems((prev) => [...prev, { kind: "route", routeId }]);
  }

  function removeAt(index: number) {
    setItems((prev) => prev.filter((_, i) => i !== index));
  }

  function move(index: number, delta: -1 | 1) {
    setItems((prev) => moveItem(prev, index, delta));
  }

  function includeExcluded(index: number) {
    const item = excluded[index];
    if (!item) return;
    setExcluded((prev) => prev.filter((_, i) => i !== index));
    setItems((prev) => [...prev, item]);
  }

  function optimize() {
    const r = optimizeTrip([...items, ...excluded], data.routes, placesById, {
      start,
      budgetMinutes: availableMinutes,
    });
    setItems(r.items);
    setExcluded(r.excluded);
    toast(
      r.excluded.length === 0
        ? "Itinerario optimizado"
        : `Itinerario optimizado: ${r.excluded.length} ítems no caben`,
    );
  }

  function onDestination(d: TripDraftDestination) {
    setDestination(d);
    setFit((f) => ({ key: f.key + 1 }));
  }

  function locateMe() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      toast.error("Tu navegador no permite obtener la ubicación.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setStart({ lat: round5(pos.coords.latitude), lng: round5(pos.coords.longitude) });
        setLocating(false);
      },
      () => {
        toast.error("No pudimos obtener tu ubicación.");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }

  function save() {
    setError(null);
    if (!destination) {
      setError("Elige un destino.");
      return;
    }
    if (items.length === 0) {
      setError("Agrega al menos un lugar o una ruta.");
      return;
    }
    const payload = {
      name,
      destination: {
        name: destination.name,
        lat: destination.center.lat,
        lng: destination.center.lng,
        bbox: destination.bbox,
      },
      availableMinutes,
      start,
      items,
    };
    startTransition(async () => {
      const res = tripId
        ? await updateTripAction(tripId, payload)
        : await createTripAction(payload);
      if (res.ok) {
        onSaved?.();
        toast.success("Viaje guardado");
        router.push(`/viajes/${res.id}`);
      } else {
        setError(res.error);
      }
    });
  }

  const over = itinerary.totalMinutes - availableMinutes;
  const nameOf = (ref: TripItemRef) =>
    ref.kind === "place"
      ? (placesById.get(ref.placeId)?.name ?? "Lugar desconocido")
      : (routesById.get(ref.routeId)?.name ?? "Ruta desconocida");

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{tripId ? "Editar viaje" : "Nuevo viaje"}</h1>
      {notice && <p className="text-sm text-muted-foreground">{notice}</p>}

      <div className="relative h-[35dvh] min-h-56 overflow-hidden rounded-lg border">
        <LazyRumboMap
          layers={layers}
          route={routeLine}
          userLocation={start}
          onMarkerClick={(_layer, id) => addPlace(id)}
          fitTo={fitTo}
          fitKey={fit.key}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        <span aria-hidden>●</span> Con audioguía ·{" "}
        <span aria-hidden style={{ color: "#64748B" }}>
          ●
        </span>{" "}
        Sin audioguía
      </p>

      <div className="flex flex-col gap-2">
        {destination ? (
          <p className="text-sm">
            Destino: <strong>{destination.name}</strong>
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">Elige un destino</p>
        )}
        <div>
          <DestinationSearch onSelect={onDestination} />
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="trip-name" className={fieldLabel}>
          Nombre
        </label>
        <Input
          id="trip-name"
          value={name}
          maxLength={120}
          placeholder="Toledo en un día"
          onChange={(e) => setName(e.target.value)}
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="trip-minutes" className={fieldLabel}>
          Tiempo disponible (minutos)
        </label>
        <div className="flex items-center gap-2">
          <Input
            id="trip-minutes"
            type="number"
            min={15}
            max={1440}
            step={15}
            inputMode="numeric"
            className="w-28"
            value={availableMinutes}
            onChange={(e) => setAvailableMinutes(Number(e.target.value) || 0)}
          />
          <span className="text-sm text-muted-foreground">= {formatMinutes(availableMinutes)}</span>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <span className={fieldLabel}>Punto de partida</span>
        <ToggleGroup
          aria-label="Punto de partida"
          variant="outline"
          size="sm"
          spacing={0}
          value={[start ? "location" : "first"]}
          onValueChange={(v) => {
            const next = v[0];
            if (next === "first") setStart(null);
            else if (next === "location" && !start) locateMe();
          }}
        >
          <ToggleGroupItem value="first">Primer lugar</ToggleGroupItem>
          <ToggleGroupItem value="location">Mi ubicación</ToggleGroupItem>
        </ToggleGroup>
        {locating && <p className="text-xs text-muted-foreground">Obteniendo ubicación…</p>}
      </div>

      <div aria-live="polite" className="flex flex-col gap-1 text-sm">
        <p>
          ≈ {formatMinutes(itinerary.totalMinutes)} · caminata{" "}
          {formatMinutes(itinerary.totalWalkMinutes)} · visitas{" "}
          {formatMinutes(itinerary.totalVisitMinutes)}
        </p>
        {over > 0.5 && (
          <p className="flex items-center gap-1 text-destructive">
            <TriangleAlert className="size-4 shrink-0" aria-hidden />
            Supera tu tiempo disponible en {formatMinutes(over)}. Toca «Optimizar» para ajustar.
          </p>
        )}
      </div>
      {itinerary.duplicates.length > 0 && (
        <ul className="text-xs text-muted-foreground">
          {itinerary.duplicates.map((d) => (
            <li key={d.placeId}>
              «{d.name}» está más de una vez (suelto y dentro de una ruta, o en dos rutas); se
              cuenta una vez.
            </li>
          ))}
        </ul>
      )}
      {itinerary.missingCount > 0 && (
        <p className="text-xs text-muted-foreground">
          {itinerary.missingCount} paradas no tienen datos y no se cuentan.
        </p>
      )}

      <div>
        <Button
          type="button"
          variant="secondary"
          onClick={optimize}
          disabled={items.length + excluded.length === 0}
        >
          <WandSparkles aria-hidden />
          Optimizar
        </Button>
      </div>

      <TripItineraryList itinerary={itinerary} onMove={move} onRemove={removeAt} />

      {excluded.length > 0 && (
        <section className="flex flex-col gap-2 rounded-lg border p-3">
          <h2 className="text-sm font-medium">No caben en {formatMinutes(availableMinutes)}</h2>
          <ul className="flex flex-col gap-2">
            {excluded.map((ref, i) => (
              <li key={itemKey(ref)} className="flex items-center justify-between gap-2 text-sm">
                <span>{nameOf(ref)}</span>
                <Button type="button" variant="secondary" size="sm" onClick={() => includeExcluded(i)}>
                  Incluir igual
                </Button>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">Los excluidos no se guardan.</p>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-medium">Rutas en el destino</h2>
        {availableRouteIds.length === 0 ? (
          <p className="text-sm text-muted-foreground">No hay rutas con paradas en este destino.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {availableRouteIds.map((rid) => {
              const r = routesById.get(rid);
              if (!r) return null;
              const inUse = used.has(itemKey({ kind: "route", routeId: rid }));
              return (
                <li key={rid} className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0">
                    <span className="font-medium">{r.name}</span>{" "}
                    <span className="text-muted-foreground">≈ {formatMinutes(routeMinutes(rid))}</span>
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={inUse}
                    onClick={() => addRoute(rid)}
                  >
                    {inUse ? "En el viaje" : "Agregar"}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-medium">Lugares en el destino</h2>
        <Input
          type="search"
          aria-label="Buscar lugares"
          placeholder="Buscar por nombre"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {filtered.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No hay lugares de tu biblioteca en este destino.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {filtered.map((p) => {
              const inUse = used.has(itemKey({ kind: "place", placeId: p.id }));
              return (
                <li key={p.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="font-medium">{p.name}</span>
                    {p.hasGuide && <span className={chip}>Audioguía</span>}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={inUse}
                    onClick={() => addPlace(p.id)}
                  >
                    {inUse ? "En el viaje" : "Agregar"}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="button" onClick={save} disabled={isPending}>
          {isPending ? "Guardando…" : "Guardar"}
        </Button>
        <Link
          href={tripId ? `/viajes/${tripId}` : "/viajes"}
          className={buttonVariants({ variant: "outline" })}
        >
          Cancelar
        </Link>
      </div>
    </div>
  );
}
