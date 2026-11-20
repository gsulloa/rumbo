"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Play } from "lucide-react";
import { toast } from "sonner";
import { getGuideSheetAction } from "@/app/actions/guides";
import type { GuideSheetData, GuidedPlaceMarker } from "@/app/actions/guides";
import { usePlayer } from "@/components/audio/player-provider";
import { AddToTripButton } from "@/components/places/add-to-trip-button";
import { DirectionsLink } from "@/components/places/directions-link";
import { SavePlaceButton } from "@/components/places/save-place-button";
import { Button, buttonVariants } from "@/components/ui/button";
import { formatAudioMinutes, guideTrack } from "@/lib/guide-track";
import { MapPlaceRequests } from "./map-place-requests";

export function GuidesSheet({ place }: { place: GuidedPlaceMarker }) {
  const [data, setData] = useState<GuideSheetData | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const { load } = usePlayer();

  useEffect(() => {
    getGuideSheetAction(place.id)
      .then(setData)
      .catch(() => {
        setFailed(true);
        toast.error("No se pudo cargar la audioguía.");
      });
  }, [place.id]);

  const long = data?.guide?.audios.find((a) => a.variant === "long");

  return (
    <div className="flex flex-col gap-3">
      <h2 className="pr-8 text-lg font-semibold">{place.name}</h2>
      <p className="text-sm text-muted-foreground">{place.visited ? "Visitado" : "Pendiente"}</p>
      {place.summary ? <p className="line-clamp-3 text-sm">{place.summary}</p> : null}
      {data === undefined && !failed ? (
        <p className="text-sm text-muted-foreground">Cargando audioguía…</p>
      ) : null}
      {data === null ? (
        <p className="text-sm text-muted-foreground">Este lugar ya no está disponible.</p>
      ) : null}
      {data ? (
        <>
          {long ? (
            <p className="text-sm text-muted-foreground">
              Audio de {formatAudioMinutes(long.durationSeconds)}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {data.guide && long ? (
              <Button
                size="sm"
                onClick={() =>
                  load(
                    guideTrack({
                      guideId: data.guide!.id,
                      guideTitle: data.guide!.title,
                      placeName: data.name,
                      variant: "long",
                      url: long.url,
                      durationSeconds: long.durationSeconds,
                      transcript: data.guide!.scriptLong,
                    }),
                    { autoplay: true },
                  )
                }
              >
                <Play />
                Escuchar
              </Button>
            ) : (
              <Button size="sm" disabled>
                Sin audio todavía
              </Button>
            )}
            <Link
              href={`/lugares/${place.slug}`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Ver ficha
            </Link>
            <Link
              href={`/rutas/solicitar?desde=${place.id}`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Solicitar ruta desde aquí
            </Link>
            <SavePlaceButton key={`${data.id}-${data.saved}`} placeId={data.id} saved={data.saved} size="sm" />
            <AddToTripButton placeId={place.id} name={place.name} />
            <DirectionsLink lat={place.lat} lng={place.lng} />
          </div>
          <MapPlaceRequests state={data.requests} />
        </>
      ) : null}
    </div>
  );
}
