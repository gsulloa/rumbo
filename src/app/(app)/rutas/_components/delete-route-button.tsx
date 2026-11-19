"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { deleteRouteAction } from "@/app/actions/routes";

export function DeleteRouteButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onClick() {
    if (!window.confirm(`¿Borrar la ruta «${name}»?`)) return;
    setError(null);
    startTransition(async () => {
      const res = await deleteRouteAction(id);
      if (res.ok) {
        toast.success("Ruta borrada");
        router.push("/rutas");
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
