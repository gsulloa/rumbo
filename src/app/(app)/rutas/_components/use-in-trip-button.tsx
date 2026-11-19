"use client";

import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useTripDraft } from "@/components/explore/use-trip-draft";

export function UseInTripButton({
  id,
  name,
  size = "default",
}: {
  id: string;
  name: string;
  size?: "sm" | "default";
}) {
  const { addItem, hasItem } = useTripDraft();
  if (hasItem("route", id)) {
    return (
      <Button variant="outline" size={size} disabled>
        En el borrador de viaje
      </Button>
    );
  }
  return (
    <Button
      size={size}
      onClick={() => {
        addItem({ kind: "route", id, name });
        toast.success("Ruta agregada al borrador de viaje");
      }}
    >
      <Plus aria-hidden />
      Usar en un viaje
    </Button>
  );
}
