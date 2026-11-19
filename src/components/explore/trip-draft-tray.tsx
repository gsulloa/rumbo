"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatTripDraftSummary } from "@/lib/trip-draft";
import { useTripDraft } from "./use-trip-draft";

export function TripDraftTray({ className }: { className?: string }) {
  const { draft } = useTripDraft();
  if (draft.items.length === 0) return null;
  return (
    <div
      role="region"
      aria-label="Borrador de viaje"
      className={cn(
        "flex items-center justify-between gap-3 border-t bg-background px-4 py-2",
        className,
      )}
    >
      <p className="text-sm">
        {formatTripDraftSummary(draft)}
        {draft.destination ? (
          <span className="text-muted-foreground"> · {draft.destination.name}</span>
        ) : null}
      </p>
      <Link href="/viajes/nuevo" className={buttonVariants({ size: "sm" })}>
        Planificar viaje <ArrowRight aria-hidden />
      </Link>
    </div>
  );
}
