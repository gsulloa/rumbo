import { cn } from "@/lib/utils";

// Medidas tomadas de `src/app/(app)/layout.tsx`: header `h-14` (top-14), bottom nav
// `min-h-14` + `border-t` (1px) + safe area, y sidebar `w-60` en `md`. Si el layout cambia
// esas medidas, hay que ajustar aquí. `--mini-player-height` la puede publicar el
// mini-player (RB-7); si no existe vale 0.
export const EXPLORER_FRAME_CLASS =
  "fixed inset-x-0 top-14 bottom-[calc(3.5rem+1px+env(safe-area-inset-bottom)+var(--mini-player-height,0px))] flex flex-col md:left-60 md:bottom-[var(--mini-player-height,0px)]";

export function ExplorerSkeleton() {
  return <div className={cn(EXPLORER_FRAME_CLASS, "animate-pulse bg-muted")} aria-hidden />;
}
