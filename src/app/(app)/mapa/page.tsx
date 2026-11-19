import { Suspense } from "react";
import { Explorer } from "@/components/explore/explorer";
import { ExplorerSkeleton } from "@/components/explore/explorer-frame";

export const metadata = { title: "Mapa" };

export default function MapaPage() {
  return (
    <>
      <h1 className="sr-only">Mapa</h1>
      <Suspense fallback={<ExplorerSkeleton />}>
        <Explorer />
      </Suspense>
    </>
  );
}
