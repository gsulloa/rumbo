"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { deleteTripAction } from "@/app/actions/trips";

export function DeleteTripButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onClick() {
    if (
      !window.confirm(`¿Borrar el viaje «${name}»? Tus lugares, rutas y visitas no se borran.`)
    ) {
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await deleteTripAction(id);
      if (res.ok) {
        toast.success("Viaje borrado");
        router.push("/viajes");
      } else {
        setError(res.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <Button variant="destructive" onClick={onClick} disabled={isPending}>
        <Trash2 aria-hidden />
        Borrar
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
