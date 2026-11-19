"use client";

import { Check, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useTripDraft } from "@/components/explore/use-trip-draft";

export function AddToTripButton({
  placeId,
  name,
  size = "sm",
}: {
  placeId: string;
  name: string;
  size?: "sm" | "default" | "lg";
}) {
  const { hasItem, addItem, removeItem } = useTripDraft();
  if (hasItem("place", placeId)) {
    return (
      <Button
        variant="secondary"
        size={size}
        aria-label="Quitar del viaje"
        onClick={() => removeItem("place", placeId)}
      >
        <Check />
        En el viaje
      </Button>
    );
  }
  return (
    <Button
      variant="outline"
      size={size}
      onClick={() => {
        addItem({ kind: "place", id: placeId, name });
        toast.success("Agregado al viaje");
      }}
    >
      <Plus />
      Agregar al viaje
    </Button>
  );
}
