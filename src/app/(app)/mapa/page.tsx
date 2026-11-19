import { Suspense } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { getCurrentUser } from "@/server/auth";

export const metadata = { title: "Mapa" };

async function Greeting() {
  const user = await getCurrentUser();
  const firstName = (user.name || user.email).split(" ")[0];
  return <p className="text-sm text-muted-foreground">Hola, {firstName}.</p>;
}

export default function MapaPage() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Mapa</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Cargando…</p>}>
        <Greeting />
      </Suspense>
      <Card>
        <CardContent className="text-sm text-muted-foreground">
          Aquí verás tus lugares en el mapa y podrás recorrer tus rutas. Esta sección estará
          disponible pronto.
        </CardContent>
      </Card>
    </div>
  );
}
