"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { cancelContentRequestAction } from "@/app/actions/content-requests";
import { Button } from "@/components/ui/button";

export function CancelRequestButton({ id }: { id: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const r = await cancelContentRequestAction({ id });
          if (r.ok) toast.success("Solicitud cancelada");
          else toast.error(r.error);
        })
      }
    >
      Cancelar
    </Button>
  );
}
