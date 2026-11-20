"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { requestRouteAction } from "@/app/actions/content-requests";
import { DestinationSearch } from "@/components/explore/destination-search";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  ROUTE_NOTE_MAX,
  ROUTE_NOTE_MIN,
  ROUTE_THEME_MAX,
  type RouteMode,
} from "@/lib/route-requests";
import type { TripDraftDestination } from "@/lib/trip-draft";

const fieldLabel = "text-sm font-medium";

type DurationValue = "none" | "120" | "240" | "480";

export function RouteRequestForm({
  start,
  initialArea,
}: {
  start: { id: string; name: string } | null;
  initialArea: TripDraftDestination | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState("");
  const [area, setArea] = useState<TripDraftDestination | null>(initialArea);
  const [duration, setDuration] = useState<DurationValue>("none");
  const [mode, setMode] = useState<RouteMode>("walk");
  const [theme, setTheme] = useState("");
  const [startPlace, setStartPlace] = useState(start);

  function submit() {
    if (!area) return;
    startTransition(async () => {
      const r = await requestRouteAction({
        note,
        brief: {
          area,
          durationMinutes: duration === "none" ? null : Number(duration),
          mode,
          theme,
        },
        startPlaceId: startPlace?.id ?? null,
      });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success("Solicitud de ruta enviada");
      router.push("/solicitudes");
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="route-note" className={fieldLabel}>
          ¿Qué ruta quieres?
        </label>
        <Textarea
          id="route-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={ROUTE_NOTE_MAX}
          rows={4}
          placeholder="Ej.: una ruta de un día por el casco antiguo de Alicante con el castillo y el mercado"
        />
        <p className="text-xs text-muted-foreground">
          {note.trim().length}/{ROUTE_NOTE_MAX}
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className={fieldLabel}>Zona</span>
        {area ? (
          <p className="text-sm">
            Zona: <strong>{area.name}</strong>
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">Elige la ciudad o zona</p>
        )}
        <DestinationSearch onSelect={(d) => setArea(d)} />
      </div>

      <div className="flex flex-col gap-1.5">
        <span className={fieldLabel}>Duración</span>
        <ToggleGroup
          aria-label="Duración"
          variant="outline"
          size="sm"
          spacing={0}
          value={[duration]}
          onValueChange={(v) => {
            if (v[0]) setDuration(v[0] as DurationValue);
          }}
          className="self-start"
        >
          <ToggleGroupItem value="none">Sin preferencia</ToggleGroupItem>
          <ToggleGroupItem value="120">2 horas</ToggleGroupItem>
          <ToggleGroupItem value="240">Medio día</ToggleGroupItem>
          <ToggleGroupItem value="480">Un día</ToggleGroupItem>
        </ToggleGroup>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className={fieldLabel}>Modo</span>
        <ToggleGroup
          aria-label="Modo"
          variant="outline"
          size="sm"
          spacing={0}
          value={[mode]}
          onValueChange={(v) => {
            if (v[0] === "walk" || v[0] === "car") setMode(v[0]);
          }}
          className="self-start"
        >
          <ToggleGroupItem value="walk">A pie</ToggleGroupItem>
          <ToggleGroupItem value="car">En coche</ToggleGroupItem>
        </ToggleGroup>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="route-theme" className={fieldLabel}>
          Temática (opcional)
        </label>
        <Input
          id="route-theme"
          value={theme}
          onChange={(e) => setTheme(e.target.value)}
          maxLength={ROUTE_THEME_MAX}
          placeholder="Ej.: modernismo, mercados, miradores"
        />
      </div>

      {startPlace ? (
        <div className="flex items-center gap-2">
          <p className="text-sm">
            Desde: <strong>{startPlace.name}</strong>
          </p>
          <Button variant="ghost" size="sm" onClick={() => setStartPlace(null)}>
            Quitar
          </Button>
        </div>
      ) : null}

      <Button
        className="self-start"
        onClick={submit}
        disabled={pending || !area || note.trim().length < ROUTE_NOTE_MIN}
      >
        Enviar solicitud
      </Button>
    </div>
  );
}
