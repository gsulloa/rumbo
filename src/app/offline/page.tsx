import { WifiOff } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

export const metadata = { title: "Sin conexión" };

export default function OfflinePage() {
  return (
    <main className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <WifiOff className="size-10 text-muted-foreground" aria-hidden />
      <h1 className="text-2xl font-semibold">Sin conexión</h1>
      <p className="text-sm text-muted-foreground">
        Esta página no está guardada en el dispositivo. Los viajes que abriste con conexión y los
        audios que descargaste siguen disponibles.
      </p>
      {/* Ancla normal (no Link): fuerza navegación completa que atiende el service worker. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/viajes" className={buttonVariants()}>
        Ir a mis viajes
      </a>
    </main>
  );
}
