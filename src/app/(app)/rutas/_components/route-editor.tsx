"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, X } from "lucide-react";
import { toast } from "sonner";
import { createRouteAction, updateRouteAction } from "@/app/actions/routes";
import { LazyRumboMap } from "@/components/map/lazy-rumbo-map";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { estimateRouteMinutes } from "@/lib/duration";
import type { MapLayer } from "@/lib/map-types";
import {
  buildDraftGraph,
  flatStopsOf,
  moveItem,
  nestableRouteIds,
  orderByProximity,
  type EditorPlace,
} from "@/lib/route-editor";
import { flattenRoute, validateRouteGraph, type RouteItemRef } from "@/lib/route-tree";
import type { RouteEditorData } from "@/server/routes";
import { formatMinutes, formatPlaces } from "./format";

const MAX_LIBRARY_RESULTS = 50;
const fieldLabel = "text-sm font-medium";

export function RouteEditor({ data }: { data: RouteEditorData }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [name, setName] = useState(data.current?.name ?? "");
  const [description, setDescription] = useState(data.current?.description ?? "");
  const [items, setItems] = useState<RouteItemRef[]>(data.current?.items ?? []);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [showRoutePicker, setShowRoutePicker] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  const currentId = data.current?.id ?? null;

  const placesById = useMemo(() => {
    const map = new Map<string, EditorPlace>();
    for (const p of data.places) {
      map.set(p.id, { id: p.id, name: p.name, lat: p.lat, lng: p.lng, visitMinutes: p.visitMinutes });
    }
    return map;
  }, [data.places]);
  const routesById = useMemo(() => new Map(data.routes.map((r) => [r.id, r])), [data.routes]);

  const { graph, selfId } = useMemo(
    () => buildDraftGraph(data.routes, currentId, name || "Esta ruta", items),
    [data.routes, currentId, name, items],
  );
  const stops = useMemo(() => flatStopsOf(selfId, graph, placesById), [selfId, graph, placesById]);
  const routeLine = useMemo(() => stops.map((p) => ({ lat: p.lat, lng: p.lng })), [stops]);
  const duration = useMemo(
    () => estimateRouteMinutes(selfId, graph, [...placesById.values()]),
    [selfId, graph, placesById],
  );
  const nestable = useMemo(
    () => nestableRouteIds(data.routes, currentId, items),
    [data.routes, currentId, items],
  );
  const directIds = useMemo(
    () => new Set(items.flatMap((i) => (i.kind === "place" ? [i.placeId] : []))),
    [items],
  );
  const layers = useMemo<MapLayer[]>(
    () => [
      {
        id: "library",
        markers: data.places.map((p) => ({
          id: p.id,
          lat: p.lat,
          lng: p.lng,
          label: p.name,
          state: directIds.has(p.id) ? "selected" : "pending",
        })),
      },
    ],
    [data.places, directIds],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("es");
    const list = q ? data.places.filter((p) => p.name.toLocaleLowerCase("es").includes(q)) : data.places;
    return list.slice(0, MAX_LIBRARY_RESULTS);
  }, [data.places, query]);

  function addPlace(id: string) {
    if (directIds.has(id)) {
      toast("Ya está en la ruta");
      return;
    }
    setItems((prev) => [...prev, { kind: "place", placeId: id }]);
  }

  function addRoute(routeId: string) {
    setItems((prev) => [...prev, { kind: "route", routeId }]);
    setShowRoutePicker(false);
  }

  function removeAt(index: number) {
    setItems((prev) => prev.filter((_, i) => i !== index));
  }

  function toggleExpanded(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function sortByProximity() {
    setItems(orderByProximity(items, graph, placesById));
    toast("Ítems ordenados por cercanía");
  }

  function save() {
    setError(null);
    // Solo UX: la autoridad es el servidor.
    const local = validateRouteGraph(graph, { maxDepth: 1 }).filter((e) => e.path.includes(selfId));
    if (local.length > 0) {
      setError(local[0].message);
      return;
    }
    startTransition(async () => {
      const payload = { name, description, items };
      const res = data.current
        ? await updateRouteAction(data.current.id, payload)
        : await createRouteAction(payload);
      if (res.ok) {
        toast.success("Ruta guardada");
        router.push(`/rutas/${res.id}`);
      } else {
        setError(res.error);
      }
    });
  }

  const itemName = (item: RouteItemRef): string =>
    item.kind === "place"
      ? (placesById.get(item.placeId)?.name ?? "Lugar desconocido")
      : (routesById.get(item.routeId)?.name ?? "Ruta desconocida");

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{data.current ? "Editar ruta" : "Nueva ruta"}</h1>

      <div className="relative h-[35dvh] min-h-56 overflow-hidden rounded-lg border">
        <LazyRumboMap
          layers={layers}
          route={routeLine}
          onMarkerClick={(_layer, id) => addPlace(id)}
          fitTo="markers"
        />
      </div>
      {data.places.length === 0 && (
        <p className="text-sm text-muted-foreground">Tu biblioteca no tiene lugares todavía.</p>
      )}

      <div className="flex flex-col gap-1.5">
        <label htmlFor="route-name" className={fieldLabel}>
          Nombre
        </label>
        <Input
          id="route-name"
          value={name}
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="route-description" className={fieldLabel}>
          Descripción
        </label>
        <textarea
          id="route-description"
          value={description}
          maxLength={2000}
          onChange={(e) => setDescription(e.target.value)}
          className="min-h-20 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
        />
      </div>

      <p className="text-sm" aria-live="polite">
        ≈ {formatMinutes(duration.totalMinutes)} · visitas {formatMinutes(duration.visitMinutes)} ·
        caminata {formatMinutes(duration.walkMinutes)}
      </p>

      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Toca un lugar en el mapa o agrégalo desde la lista.
        </p>
      ) : (
        <ol className="flex flex-col gap-2">
          {items.map((item, index) => {
            const label = itemName(item);
            const key = item.kind === "place" ? `p-${item.placeId}` : `r-${item.routeId}`;
            const isOpen = item.kind === "route" && expanded.has(item.routeId);
            const panelId = item.kind === "route" ? `editor-panel-${item.routeId}` : undefined;
            return (
              <li key={key} className="rounded-lg border">
                <div className="flex items-center gap-1 px-2 py-1.5">
                  <span className="w-6 shrink-0 text-right text-sm text-muted-foreground">
                    {index + 1}.
                  </span>
                  {item.kind === "route" ? (
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center gap-1 text-left text-sm font-medium"
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      onClick={() => toggleExpanded(item.routeId)}
                    >
                      {isOpen ? (
                        <ChevronDown className="size-4 shrink-0" aria-hidden />
                      ) : (
                        <ChevronRight className="size-4 shrink-0" aria-hidden />
                      )}
                      <span className="truncate">{label}</span>
                      <span className="shrink-0 text-muted-foreground">
                        · {formatPlaces(flattenRoute(item.routeId, graph).stops.length)}
                      </span>
                    </button>
                  ) : (
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{label}</span>
                  )}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Subir «${label}»`}
                    disabled={index === 0}
                    onClick={() => setItems((prev) => moveItem(prev, index, -1))}
                  >
                    <ArrowUp aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Bajar «${label}»`}
                    disabled={index === items.length - 1}
                    onClick={() => setItems((prev) => moveItem(prev, index, 1))}
                  >
                    <ArrowDown aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Quitar «${label}»`}
                    onClick={() => removeAt(index)}
                  >
                    <X aria-hidden />
                  </Button>
                </div>
                {item.kind === "route" && isOpen && (
                  <ul id={panelId} className="flex flex-col gap-1 border-t px-3 py-2 text-sm">
                    {flatStopsOf(item.routeId, graph, placesById).map((p) => (
                      <li key={p.id} className="text-muted-foreground">
                        {p.name}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      )}

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setShowRoutePicker((v) => !v)}>
          Agregar ruta
        </Button>
        <Button variant="outline" disabled={items.length < 2} onClick={sortByProximity}>
          Ordenar por cercanía
        </Button>
      </div>

      {showRoutePicker && (
        <div className="flex flex-col gap-2 rounded-lg border p-3">
          {nestable.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No hay rutas que se puedan agregar aquí (solo se permite un nivel de anidamiento).
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {nestable.map((id) => (
                <li key={id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate">{routesById.get(id)?.name}</span>
                  <Button size="sm" variant="secondary" onClick={() => addRoute(id)}>
                    Agregar
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <label htmlFor="route-library-search" className={fieldLabel}>
          Biblioteca
        </label>
        <Input
          id="route-library-search"
          type="search"
          placeholder="Buscar lugar…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <ul className="flex flex-col gap-1">
          {filtered.map((p) => {
            const inRoute = directIds.has(p.id);
            return (
              <li key={p.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 truncate">{p.name}</span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={inRoute}
                  onClick={() => addPlace(p.id)}
                >
                  {inRoute ? "En la ruta" : "Agregar"}
                </Button>
              </li>
            );
          })}
        </ul>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button onClick={save} disabled={isPending}>
          {isPending ? "Guardando…" : "Guardar"}
        </Button>
        <Link
          href={data.current ? `/rutas/${data.current.id}` : "/rutas"}
          className={buttonVariants({ variant: "outline" })}
        >
          Cancelar
        </Link>
      </div>
    </div>
  );
}
