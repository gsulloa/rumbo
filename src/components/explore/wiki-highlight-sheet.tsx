"use client";

import { ZoomIn } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { wikiArticleUrl, wikiLabel, type WikiPlace } from "@/lib/wiki-geosearch";

const linkClass = buttonVariants({ variant: "outline", size: "sm" });

export function WikiHighlightSheet({
  place,
  onZoomIn,
}: {
  place: WikiPlace;
  onZoomIn: () => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div>
        <h2 className="pr-8 text-lg font-semibold">{wikiLabel(place.title)}</h2>
        <p className="text-sm text-muted-foreground">
          Destacado de Wikipedia. Acércate para ver el lugar en OpenStreetMap y agregarlo a tu
          biblioteca.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={onZoomIn}>
          <ZoomIn />
          Ver de cerca
        </Button>
        <a
          href={wikiArticleUrl(place.pageId)}
          target="_blank"
          rel="noopener noreferrer"
          className={linkClass}
        >
          Leer en Wikipedia
        </a>
      </div>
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
