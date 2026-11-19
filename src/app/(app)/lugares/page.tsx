import { Card, CardContent } from "@/components/ui/card";

export const metadata = { title: "Lugares" };

export default function LugaresPage() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Lugares</h1>
      <Card>
        <CardContent className="text-sm text-muted-foreground">
          Aquí guardarás tus lugares e importarás listas desde JSON. Esta sección estará disponible pronto.
        </CardContent>
      </Card>
    </div>
  );
}
