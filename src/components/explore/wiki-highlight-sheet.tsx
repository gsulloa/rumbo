"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, FileText, Plus, ZoomIn } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { addWikipediaPlaceToLibrary } from "@/app/actions/wikipedia-places";
import { wikiArticleUrl, wikiLabel, type WikiPlace } from "@/lib/wiki-geosearch";
import type { WikipediaPlaceMatch } from "@/server/wikipedia-places";
import { PlaceRequestsLoader, requestGuideAfterSave } from "./map-place-requests";
import { useTripDraft } from "./use-trip-draft";

const linkClass = buttonVariants({ variant: "outline", size: "sm" });

export function WikiHighlightSheet({
  place,
  osmChecked,
  saved,
  onZoomIn,
  onAdded,
}: {
  place: WikiPlace;
  /** true: ya se buscó su pareja en OSM (zoom ≥14) y no hay. */
  osmChecked: boolean;
  saved: WikipediaPlaceMatch | null;
  onZoomIn: () => void;
  onAdded: (place: WikipediaPlaceMatch) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { addItem, hasItem } = useTripDraft();
  const [requestedId, setRequestedId] = useState<string | null>(null);

  function saveAndRequest() {
    if (!place.wikidata) return;
    const wikidata = place.wikidata;
    startTransition(async () => {
      const r = await addWikipediaPlaceToLibrary({
        pageId: place.pageId,
        title: place.title,
        wikidata,
        lat: place.lat,
        lng: place.lng,
      });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      const requested = await requestGuideAfterSave(r.place.id, () =>
        router.push("/solicitudes"),
      );
      if (requested) setRequestedId(r.place.id);
      onAdded(r.place);
    });
  }

  function add() {
    if (!place.wikidata) return;
    const wikidata = place.wikidata;
    startTransition(async () => {
      const r = await addWikipediaPlaceToLibrary({
        pageId: place.pageId,
        title: place.title,
        wikidata,
        lat: place.lat,
        lng: place.lng,
      });
      if (r.ok) {
        onAdded(r.place);
        toast.success(r.created ? "Agregado a tu biblioteca" : "Ya estaba en tu biblioteca");
      } else {
        toast.error(r.error);
      }
    });
  }

  const inLibrary = saved?.saved ? saved : null;
  const inTrip = inLibrary ? hasItem("place", inLibrary.id) : false;

  return (
    <div className="flex flex-col gap-3">
      <div>
        <h2 className="pr-8 text-lg font-semibold">{wikiLabel(place.title)}</h2>
        <p className="text-sm text-muted-foreground">
          {saved
            ? `${saved.saved ? "En tu biblioteca" : "En el catálogo"} · ${saved.hasGuide ? "Con audioguía" : "Sin audioguía"}`
            : osmChecked
              ? "Destacado de Wikipedia. No está en OpenStreetMap; puedes agregarlo a tu biblioteca con su nombre y ubicación."
              : "Destacado de Wikipedia. Acércate para ver el lugar en OpenStreetMap y agregarlo a tu biblioteca."}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {!osmChecked ? (
          <Button size="sm" onClick={onZoomIn}>
            <ZoomIn />
            Ver de cerca
          </Button>
        ) : null}
        <a
          href={wikiArticleUrl(place.pageId)}
          target="_blank"
          rel="noopener noreferrer"
          className={linkClass}
        >
          Leer en Wikipedia
        </a>
      </div>
      {osmChecked ? (
        inLibrary ? (
          <>
            <Button
              disabled={inTrip}
              onClick={() => addItem({ kind: "place", id: inLibrary.id, name: inLibrary.name })}
            >
              {inTrip ? (
                <>
                  <Check /> En el viaje
                </>
              ) : (
                <>
                  <Plus /> Agregar al viaje
                </>
              )}
            </Button>
            <PlaceRequestsLoader
              key={inLibrary.id}
              placeId={inLibrary.id}
              guideJustRequested={requestedId === inLibrary.id}
            />
          </>
        ) : place.wikidata ? (
          <>
            <Button disabled={pending} onClick={add}>
              <Plus /> {pending ? "Agregando…" : "Agregar a la biblioteca"}
            </Button>
            <Button variant="outline" disabled={pending} onClick={saveAndRequest}>
              <FileText /> Guardar y solicitar guía
            </Button>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Este artículo no tiene identificador de Wikidata; no se puede guardar.
          </p>
        )
      ) : null}
      <p className="text-xs text-muted-foreground">
        Fuente:{" "}
        <a
          href="https://creativecommons.org/licenses/by-sa/4.0/deed.es"
          target="_blank"
          rel="noopener noreferrer"
          className="underline"
        >
          Wikipedia (CC BY-SA 4.0)
        </a>
      </p>
    </div>
  );
}
