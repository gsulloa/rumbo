import { Card, CardContent } from "@/components/ui/card";

export const metadata = { title: "Rutas" };

export default function RutasPage() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Rutas</h1>
      <Card>
        <CardContent className="text-sm text-muted-foreground">
          Aquí planificarás rutas entre tus lugares y escucharás sus audioguías. Esta sección estará disponible pronto.
        </CardContent>
      </Card>
    </div>
  );
}
