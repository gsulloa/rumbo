import Link from "next/link";
import { Footprints } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

export function StartRunLink({ tripId, resume }: { tripId: string; resume: boolean }) {
  return (
    <Link href={`/viajes/${tripId}/recorrido`} className={buttonVariants()}>
      <Footprints aria-hidden />
      {resume ? "Continuar recorrido" : "Empezar recorrido"}
    </Link>
  );
}
