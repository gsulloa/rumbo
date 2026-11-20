"use client";

import { useState, useTransition } from "react";
import { Bookmark, BookmarkCheck } from "lucide-react";
import { toast } from "sonner";
import { savePlaceAction, unsavePlaceAction } from "@/app/actions/library";
import { Button } from "@/components/ui/button";

export function SavePlaceButton({
  placeId,
  saved,
  size = "default",
}: {
  placeId: string;
  saved: boolean;
  size?: "sm" | "default";
}) {
  const [isSaved, setSaved] = useState(saved);
  const [pending, startTransition] = useTransition();

  function toggle() {
    startTransition(async () => {
      if (isSaved) {
        const r = await unsavePlaceAction(placeId);
        if (r.ok) {
          setSaved(false);
          toast.success("Quitado de tu biblioteca");
        } else {
          toast.error(r.error);
        }
      } else {
        const r = await savePlaceAction(placeId);
        if (r.ok) {
          setSaved(true);
          toast.success("Guardado en tu biblioteca");
        } else {
          toast.error(r.error);
        }
      }
    });
  }

  return isSaved ? (
    <Button variant="secondary" size={size} aria-pressed onClick={toggle} disabled={pending}>
      <BookmarkCheck />
      En tu biblioteca
    </Button>
  ) : (
    <Button variant="outline" size={size} onClick={toggle} disabled={pending}>
      <Bookmark />
      Guardar en mi biblioteca
    </Button>
  );
}
