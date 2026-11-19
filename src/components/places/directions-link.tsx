"use client";

import { useSyncExternalStore } from "react";
import { Navigation } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { preferredDirectionsUrl } from "@/lib/directions";
import { cn } from "@/lib/utils";

const subscribe = () => () => {};

export function DirectionsLink({
  lat,
  lng,
  className,
}: {
  lat: number;
  lng: number;
  className?: string;
}) {
  const ua = useSyncExternalStore(
    subscribe,
    () => navigator.userAgent,
    () => "",
  );
  const href = preferredDirectionsUrl(ua, { lat, lng });
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(buttonVariants({ variant: "outline", size: "sm" }), className)}
    >
      <Navigation />
      Cómo llegar
    </a>
  );
}
