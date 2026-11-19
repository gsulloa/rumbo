import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function PlaceNotFound() {
  return (
    <div className="flex max-w-2xl flex-col items-start gap-3">
      <h1 className="text-2xl font-semibold">Lugar no encontrado</h1>
      <p className="text-muted-foreground">No existe o no pertenece a tu cuenta.</p>
      <Link href="/lugares" className={buttonVariants({ variant: "outline", size: "sm" })}>
        Volver a Lugares
      </Link>
    </div>
  );
}
