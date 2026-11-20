"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, LocateFixed } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { usePlayer } from "@/components/audio/player-provider";
import { EXPLORER_FRAME_CLASS } from "@/components/explore/explorer-frame";
import { LazyRumboMap } from "@/components/map/lazy-rumbo-map";
import { useGeolocation } from "@/components/map/use-geolocation";
import { haversineMeters, walkMinutes } from "@/lib/geo";
import { guideTrack } from "@/lib/guide-track";
import type { MapLayer } from "@/lib/map-types";
import { buildTripRun, guidedNeighbors } from "@/lib/trip-run";
import {
  markSkippedAction,
  markVisitedAction,
  setTripCurrentPlaceAction,
  undoLastVisitAction,
} from "@/app/actions/visits";
import type { TripRunData } from "@/server/trip-run";
import type { TripRunState } from "@/server/visits";
import { TripRunCurrentStop } from "./trip-run-current-stop";
import { TripRunStopList } from "./trip-run-stop-list";

const STALE_MS = 30_000;

export function TripRunView({ data }: { data: TripRunData }) {
  const { trip } = data;
  const [visits, setVisits] = useState(data.visits);
  const [savedCurrent, setSavedCurrent] = useState(data.currentPlaceId);
  const [pending, startTransition] = useTransition();
  const [marking, setMarking] = useState(false);
  // Mientras hay escrituras en vuelo, un `data` nuevo (router.refresh o revalidación) puede ser
  // anterior a la escritura: se marca como consumido sin aplicarlo. Cada escritura deja el estado
  // correcto (applyState o selección optimista confirmada).
  const writing = pending || marking;
  const [syncedData, setSyncedData] = useState(data);
  if (syncedData !== data) {
    setSyncedData(data);
    if (!writing) {
      setVisits(data.visits);
      setSavedCurrent(data.currentPlaceId);
    }
  }
  const busyRef = useRef(false);
  const router = useRouter();
  const refreshIfStale = useEffectEvent(() => {
    if (Date.now() - data.fetchedAt > STALE_MS) router.refresh();
  });
  useEffect(() => {
    refreshIfStale();
    const onVisible = () => {
      if (document.visibilityState === "visible") refreshIfStale();
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) refreshIfStale();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);
  const { load, setQueueHandlers } = usePlayer();
  const geo = useGeolocation();
  const { start: startGeo, stop: stopGeo } = geo;

  const placesById = useMemo(() => new Map(trip.places.map((p) => [p.id, p])), [trip.places]);
  const run = useMemo(
    () => buildTripRun(trip.items, trip.routes, placesById, visits, savedCurrent),
    [trip.items, trip.routes, placesById, visits, savedCurrent],
  );
  const current = run.stops.find((s) => s.place.id === run.currentPlaceId) ?? null;
  const guided = useMemo(() => new Set(Object.keys(data.guides)), [data.guides]);
  const neighbors = guidedNeighbors(
    run.stops.map((s) => s.place.id),
    run.currentPlaceId,
    guided,
  );

  useEffect(() => {
    let cancelled = false;
    navigator.permissions
      ?.query({ name: "geolocation" as PermissionName })
      .then((s) => {
        if (!cancelled && s.state === "granted") startGeo();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [startGeo]);

  const position = geo.position;
  const meters = position && current ? haversineMeters(position, current.place) : null;
  const minutes = meters !== null ? walkMinutes(meters, trip.walkingSpeedKmh) : null;

  const route = useMemo(
    () => run.stops.map((s) => ({ lat: s.place.lat, lng: s.place.lng })),
    [run.stops],
  );
  const layers = useMemo<MapLayer[]>(
    () => [
      {
        id: "run",
        markers: run.stops.map((s) => ({
          id: s.place.id,
          lat: s.place.lat,
          lng: s.place.lng,
          label: `${s.number}. ${s.place.name}`,
          state:
            s.place.id === run.currentPlaceId
              ? ("current" as const)
              : s.status === "pending"
                ? ("pending" as const)
                : ("visited" as const),
        })),
      },
    ],
    [run.stops, run.currentPlaceId],
  );
  const userLat = position?.lat;
  const userLng = position?.lng;
  const userLocation = useMemo(
    () => (userLat !== undefined && userLng !== undefined ? { lat: userLat, lng: userLng } : null),
    [userLat, userLng],
  );

  const queuedStopRef = useRef<string | null>(null);
  const flushingRef = useRef(false);

  // Un solo request a la vez; los toques intermedios se descartan y se envía el último.
  function selectStop(placeId: string) {
    if (placeId === run.currentPlaceId) return;
    setSavedCurrent(placeId);
    queuedStopRef.current = placeId;
    if (flushingRef.current) return;
    flushingRef.current = true;
    let confirmed = savedCurrent; // último valor confirmado por el servidor
    startTransition(async () => {
      try {
        while (queuedStopRef.current) {
          const target = queuedStopRef.current;
          queuedStopRef.current = null;
          const r = await setTripCurrentPlaceAction({ tripId: trip.id, placeId: target });
          if (r.ok) confirmed = target;
          else if (queuedStopRef.current === null) {
            setSavedCurrent(confirmed);
            toast.error(r.error);
          }
        }
      } finally {
        flushingRef.current = false;
      }
    });
  }

  function applyState(s: TripRunState) {
    setVisits(s.visits);
    setSavedCurrent(s.currentPlaceId);
  }

  function undo() {
    startTransition(async () => {
      const r = await undoLastVisitAction({ tripId: trip.id });
      if (r.ok) {
        applyState(r.trip);
        toast("Marca deshecha");
      } else {
        toast.error(r.error);
      }
    });
  }

  async function markVisited(notes: string): Promise<boolean> {
    if (!current || busyRef.current) return false;
    busyRef.current = true;
    setMarking(true);
    try {
      const { id, name } = current.place;
      const r = await markVisitedAction({
        tripId: trip.id,
        placeId: id,
        notes: notes.trim() || undefined,
      });
      if (r.ok && r.duplicate) {
        if (r.trip) applyState(r.trip);
        return true;
      }
      if (r.ok && r.trip) {
        applyState(r.trip);
        toast.success(`«${name}» visitado`, { action: { label: "Deshacer", onClick: undo } });
        return true;
      }
      if (!r.ok) toast.error(r.error);
      return false;
    } finally {
      busyRef.current = false;
      setMarking(false);
    }
  }

  function skip() {
    if (!current || busyRef.current) return;
    busyRef.current = true;
    const placeId = current.place.id;
    startTransition(async () => {
      try {
        const r = await markSkippedAction({ tripId: trip.id, placeId });
        if (r.ok && r.trip) {
          applyState(r.trip);
          toast("Parada omitida", { action: { label: "Deshacer", onClick: undo } });
        } else if (!r.ok) {
          toast.error(r.error);
        }
      } finally {
        busyRef.current = false;
      }
    });
  }

  function trackFor(placeId: string) {
    const g = data.guides[placeId];
    const place = placesById.get(placeId);
    if (!g || !place) return null;
    return guideTrack({
      guideId: g.guideId,
      guideTitle: g.title,
      placeName: place.name,
      variant: g.variant,
      url: g.url,
      durationSeconds: g.durationSeconds,
      transcript: g.transcript,
    });
  }

  function listen() {
    if (!current) return;
    const t = trackFor(current.place.id);
    if (t) load(t, { autoplay: true });
  }

  const playStop = useEffectEvent((placeId: string) => {
    selectStop(placeId);
    const t = trackFor(placeId);
    if (t) load(t, { autoplay: true });
  });

  const { previous, next } = neighbors;
  useEffect(
    () =>
      setQueueHandlers({
        onPrevious: previous ? () => playStop(previous) : undefined,
        onNext: next ? () => playStop(next) : undefined,
      }),
    [previous, next, setQueueHandlers],
  );

  const total = run.stops.length;

  return (
    <div className={EXPLORER_FRAME_CLASS}>
      <div className="relative min-h-0 flex-1">
        <LazyRumboMap
          layers={layers}
          route={route}
          userLocation={userLocation}
          fitTo="route"
          onMarkerClick={(_, id) => selectStop(id)}
        />
        <div className="pointer-events-none absolute left-3 right-14 top-3 z-10 flex flex-col items-start gap-2">
          <Link
            href={`/viajes/${trip.id}`}
            className={`${buttonVariants({ variant: "outline", size: "sm" })} pointer-events-auto bg-background`}
          >
            <ArrowLeft aria-hidden />
            Volver al viaje
          </Link>
          {geo.status !== "watching" && (
            <div className="pointer-events-auto rounded-md border bg-background px-3 py-2 text-sm shadow-sm">
              {geo.status === "idle" && (
                <Button size="sm" onClick={() => startGeo()}>
                  <LocateFixed />
                  Activar ubicación
                </Button>
              )}
              {geo.status === "prompting" && <p>Buscando tu ubicación…</p>}
              {geo.status === "denied" && (
                <p>
                  Permiso de ubicación denegado. El recorrido sigue sin GPS; puedes activarlo en
                  los ajustes del navegador.
                </p>
              )}
              {geo.status === "unavailable" && (
                <div className="flex flex-col items-start gap-1">
                  <p>No se pudo obtener tu ubicación. El recorrido sigue sin GPS.</p>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      stopGeo();
                      startGeo();
                    }}
                  >
                    Reintentar
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <section
        aria-label="Recorrido"
        className="flex max-h-[50dvh] flex-col gap-4 overflow-y-auto border-t bg-background p-4"
      >
        {total === 0 ? (
          <>
            <p className="text-sm">Este viaje no tiene paradas.</p>
            <Link
              href={`/viajes/${trip.id}/editar`}
              className={buttonVariants({ variant: "outline" })}
            >
              Editar viaje
            </Link>
          </>
        ) : (
          <>
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-semibold">{trip.name}</h2>
              <p className="text-sm text-muted-foreground">
                {run.visitedCount}/{total} visitadas
              </p>
            </div>
            {run.completed && (
              <Card className="p-4">
                <p className="font-semibold">Viaje completado</p>
                <p className="text-sm text-muted-foreground">
                  Visitaste {run.visitedCount} de {total} paradas.
                </p>
              </Card>
            )}
            {current && (
              <TripRunCurrentStop
                key={current.place.id}
                stop={current}
                total={total}
                distanceMeters={meters}
                walkMinutes={minutes}
                hasGuide={current.place.hasGuide}
                canListen={guided.has(current.place.id)}
                pending={pending || marking}
                onListen={listen}
                onMarkVisited={markVisited}
                onSkip={skip}
              />
            )}
            <TripRunStopList
              groups={run.groups}
              currentPlaceId={run.currentPlaceId}
              guided={guided}
              canUndo={visits.length > 0}
              pending={pending}
              onSelect={selectStop}
              onUndo={undo}
            />
          </>
        )}
      </section>
    </div>
  );
}
