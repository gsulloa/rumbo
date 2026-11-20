"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AudioLines, Check, FileText } from "lucide-react";
import { toast } from "sonner";
import { requestContentAction } from "@/app/actions/content-requests";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { REQUEST_STATUS_LABEL, type RequestStatus } from "@/lib/content-requests";

type Common = { status?: RequestStatus; mine?: boolean; onCreated?: () => void };

type Props = Common &
  (
    | { kind: "guide"; placeId: string; open: boolean; label: string; withNote: true }
    | { kind: "stops"; placeId: string; open: boolean; label: string; withNote: true }
    | {
        kind: "audio";
        placeId: string;
        guideId: string;
        open: boolean;
        label: string;
        withNote?: false;
      }
  );

const OPEN_LABEL = {
  guide: "Guía solicitada",
  stops: "Puntos solicitados",
  audio: "Audio solicitado",
} as const;

const OTHER_LABEL = {
  guide: "Guía ya solicitada",
  stops: "Puntos ya solicitados",
  audio: "Audio ya solicitado",
} as const;

export function RequestContentButton(props: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [formOpen, setFormOpen] = useState(false);
  const [note, setNote] = useState("");
  const { kind, placeId, open, label, status } = props;

  function submit() {
    startTransition(async () => {
      const r = await requestContentAction(
        props.kind === "audio"
          ? { kind: "audio", placeId, guideId: props.guideId }
          : { kind, placeId, note },
      );
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      setFormOpen(false);
      setNote("");
      if (r.duplicate) {
        toast.info("Ya está solicitado; lo verás aquí cuando esté listo");
      } else {
        toast.success("Solicitud enviada", {
          action: { label: "Ver", onClick: () => router.push("/solicitudes") },
        });
      }
      props.onCreated?.();
    });
  }

  if (open && props.mine === false) {
    return (
      <Button variant="secondary" size="sm" disabled>
        <Check />
        {status ? `${OTHER_LABEL[kind]} · ${REQUEST_STATUS_LABEL[status]}` : OTHER_LABEL[kind]}
      </Button>
    );
  }

  if (open) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" disabled>
          <Check />
          {status ? `${OPEN_LABEL[kind]} · ${REQUEST_STATUS_LABEL[status]}` : OPEN_LABEL[kind]}
        </Button>
        <Link href="/solicitudes" className="text-sm underline underline-offset-4">
          Ver solicitudes
        </Link>
      </div>
    );
  }

  const Icon = kind === "audio" ? AudioLines : FileText;

  if (props.withNote) {
    if (!formOpen) {
      return (
        <Button variant="outline" size="sm" onClick={() => setFormOpen(true)}>
          <Icon />
          {label}
        </Button>
      );
    }
    return (
      <div className="flex w-full flex-col gap-2">
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          placeholder="Opcional: qué te gustaría saber o ampliar"
          aria-label="Nota para la solicitud"
          disabled={pending}
        />
        <div className="flex gap-2">
          <Button size="sm" onClick={submit} disabled={pending}>
            Enviar solicitud
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={pending}>
            Cancelar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <Button variant="outline" size="sm" onClick={submit} disabled={pending}>
      <Icon />
      {label}
    </Button>
  );
}
