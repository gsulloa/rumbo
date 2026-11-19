"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleCheck, Download, LoaderCircle, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  downloadTripAudio,
  estimateUsage,
  getCachedUrls,
  isOfflineSupported,
  removeTripAudio,
  type DownloadProgress,
} from "@/lib/offline-audio";
import { formatMegabytes, summarizeTripAudio, type TripAudioEntry } from "@/lib/offline-set";

type Phase = "checking" | "unsupported" | "idle" | "downloading" | "removing";
type Summary = ReturnType<typeof summarizeTripAudio>;

export function TripOfflineButton({
  tripId,
  entries,
}: {
  tripId: string;
  entries: TripAudioEntry[];
}) {
  const urls = useMemo(() => entries.map((e) => e.url), [entries]);
  const [phase, setPhase] = useState<Phase>("checking");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const cached = await getCachedUrls(urls);
    setSummary(summarizeTripAudio(entries, cached));
    setUsage(await estimateUsage());
    setPhase("idle");
  }, [entries, urls]);

  useEffect(() => {
    void (async () => {
      if (!isOfflineSupported()) {
        setPhase("unsupported");
        return;
      }
      try {
        await refresh();
      } catch {
        setPhase("unsupported");
      }
    })();
  }, [refresh]);

  async function download() {
    setError(null);
    setPhase("downloading");
    try {
      await downloadTripAudio(tripId, entries, setProgress);
      toast.success("Audios descargados: disponibles sin conexión");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo descargar.");
    }
    await refresh();
  }

  async function remove() {
    setPhase("removing");
    await removeTripAudio(tripId, urls);
    toast.success("Descarga quitada");
    await refresh();
  }

  const hint = "text-sm text-muted-foreground";
  let body: React.ReactNode;
  if (entries.length === 0) {
    body = <p className={hint}>Este viaje no tiene audios para descargar.</p>;
  } else if (phase === "unsupported") {
    body = <p className={hint}>Este navegador no permite descargar audios.</p>;
  } else if (phase === "checking" || !summary) {
    body = (
      <Button variant="outline" disabled>
        <Download aria-hidden />
        Descargar audios
      </Button>
    );
  } else if (phase === "downloading") {
    const pct =
      progress && progress.totalBytes > 0
        ? Math.round((progress.doneBytes / progress.totalBytes) * 100)
        : 0;
    body = (
      <Button variant="outline" disabled>
        <LoaderCircle className="animate-spin" aria-hidden />
        <span aria-live="polite">
          Descargando {progress?.doneFiles ?? 0} de {progress?.totalFiles ?? entries.length} · {pct} %
        </span>
      </Button>
    );
  } else {
    const busy = phase === "removing";
    const removeButton = (
      <Button variant="ghost" onClick={remove} disabled={busy}>
        <Trash2 aria-hidden />
        Quitar descarga
      </Button>
    );
    if (summary.status === "none") {
      body = (
        <Button variant="outline" onClick={download} disabled={busy}>
          <Download aria-hidden />
          Descargar audios ({formatMegabytes(summary.totalBytes)})
        </Button>
      );
    } else if (summary.status === "partial") {
      body = (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={download} disabled={busy}>
            <Download aria-hidden />
            Completar descarga ({formatMegabytes(summary.missingBytes)})
          </Button>
          {removeButton}
        </div>
      );
    } else {
      body = (
        <div className="flex flex-wrap items-center gap-2">
          <p className="flex items-center gap-1 text-sm">
            <CircleCheck className="size-4 text-primary" aria-hidden />
            Disponible offline · {formatMegabytes(summary.totalBytes)}
          </p>
          {removeButton}
        </div>
      );
    }
  }

  return (
    <div className="flex flex-col gap-1">
      {body}
      {usage && summary && summary.status !== "none" && summary.status !== "empty" ? (
        <p className="text-xs text-muted-foreground">
          Rumbo usa {formatMegabytes(usage.usage)} de {formatMegabytes(usage.quota)} en este
          dispositivo.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
