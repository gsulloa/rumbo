"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  Check,
  FileText,
  Globe,
  Map as MapIcon,
  Navigation,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { addOsmPlaceToLibrary } from "@/app/actions/osm-places";
import { preferredDirectionsUrl } from "@/lib/directions";
import {
  osmCategoryLabel,
  osmElementUrl,
  safeHttpUrl,
  wikipediaUrl,
  type OsmPoi,
} from "@/lib/overpass";
import type { OsmPlaceMatch } from "@/server/places";
import { OsmAttribution } from "./osm-attribution";
import { PlaceRequestsLoader, requestGuideAfterSave } from "./map-place-requests";
import { useTripDraft } from "./use-trip-draft";

const linkClass = buttonVariants({ variant: "outline", size: "sm" });

export function OsmPoiSheet({
  poi,
  match,
  onAdded,
}: {
  poi: OsmPoi;
  match: OsmPlaceMatch | null;
  onAdded: (place: OsmPlaceMatch) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { addItem, hasItem } = useTripDraft();
  const [requestedId, setRequestedId] = useState<string | null>(null);
  const wiki = wikipediaUrl(poi.tags.wikipedia);
  const site = safeHttpUrl(poi.tags.website);
  const directions = preferredDirectionsUrl(
    typeof navigator !== "undefined" ? navigator.userAgent : "",
    { lat: poi.lat, lng: poi.lng },
  );

  const saveInput = {
    osmType: poi.osmType,
    osmId: poi.osmId,
    name: poi.name,
    lat: poi.lat,
    lng: poi.lng,
    category: poi.category,
    tags: poi.tags,
  };

  function saveAndRequest() {
    startTransition(async () => {
      const r = await addOsmPlaceToLibrary(saveInput);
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
    startTransition(async () => {
      const r = await addOsmPlaceToLibrary(saveInput);
      if (r.ok) {
        onAdded(r.place);
        toast.success(r.created ? "Guardado en tu biblioteca" : "Ya estaba en tu biblioteca");
      } else {
        toast.error(r.error);
      }
    });
  }

  const savedMatch = match?.saved ? match : null;
  const inTrip = savedMatch ? hasItem("place", savedMatch.id) : false;

  return (
    <div className="flex flex-col gap-3">
      <div>
        <h2 className="pr-8 text-lg font-semibold">{poi.name}</h2>
        <p className="text-sm text-muted-foreground">{osmCategoryLabel(poi.category)}</p>
        {match ? (
          <p className="text-sm">
            {match.saved ? "En tu biblioteca" : "En el catálogo"} ·{" "}
            {match.hasGuide ? "Con audioguía" : "Sin audioguía"}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        {wiki ? (
          <a href={wiki} target="_blank" rel="noopener noreferrer" className={linkClass}>
            <BookOpen /> Wikipedia
          </a>
        ) : null}
        {site ? (
          <a href={site} target="_blank" rel="noopener noreferrer" className={linkClass}>
            <Globe /> Sitio web
          </a>
        ) : null}
        <a
          href={osmElementUrl(poi.osmType, poi.osmId)}
          target="_blank"
          rel="noopener noreferrer"
          className={linkClass}
        >
          <MapIcon /> Ver en OpenStreetMap
        </a>
        <a href={directions} target="_blank" rel="noopener noreferrer" className={linkClass}>
          <Navigation /> Cómo llegar
        </a>
      </div>
      {savedMatch ? (
        <>
          <Button
            disabled={inTrip}
            onClick={() => addItem({ kind: "place", id: savedMatch.id, name: savedMatch.name })}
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
            key={savedMatch.id}
            placeId={savedMatch.id}
            guideJustRequested={requestedId === savedMatch.id}
          />
        </>
      ) : (
        <>
          <Button disabled={pending} onClick={add}>
            <Plus />{" "}
            {pending ? "Guardando…" : match ? "Guardar en mi biblioteca" : "Agregar a la biblioteca"}
          </Button>
          <Button variant="outline" disabled={pending} onClick={saveAndRequest}>
            <FileText /> Guardar y solicitar guía
          </Button>
        </>
      )}
      <OsmAttribution className="mt-1" />
    </div>
  );
}
