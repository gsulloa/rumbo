import { Suspense } from "react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CancelRequestButton } from "@/components/requests/cancel-request-button";
import {
  decodeRequestCursor,
  REQUEST_KIND_LABEL,
  REQUEST_STATUS_LABEL,
  type RequestStatus,
} from "@/lib/content-requests";
import { formatRouteBrief } from "@/lib/route-requests";
import { requireUser } from "@/server/auth";
import { listContentRequests } from "@/server/content-requests";

export const metadata = { title: "Solicitudes" };

const STATUS_CLASS: Record<RequestStatus, string> = {
  pending: "bg-muted",
  in_progress: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100",
  done: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100",
  failed: "bg-destructive/10 text-destructive",
};

export default function SolicitudesPage({ searchParams }: PageProps<"/solicitudes">) {
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Solicitudes</h1>
      <p className="text-sm text-muted-foreground">
        Las solicitudes las procesa el worker de contenido en tu equipo. Recarga la página para ver
        el estado actualizado.
      </p>
      <Suspense fallback={<RequestsSkeleton />}>
        <RequestsContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function RequestsSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-20 animate-pulse rounded-lg bg-muted" />
      ))}
    </div>
  );
}

async function RequestsContent({
  searchParams,
}: {
  searchParams: PageProps<"/solicitudes">["searchParams"];
}) {
  const { cursor } = await searchParams;
  const userId = await requireUser();
  const parsed = decodeRequestCursor(cursor);
  const { items, nextCursor } = await listContentRequests(userId, { cursor: parsed });
  const dateFmt = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeStyle: "short" });

  if (items.length === 0 && !parsed) {
    return (
      <Card>
        <CardContent className="flex flex-col items-start gap-3 text-sm">
          <p className="text-muted-foreground">
            No tienes solicitudes. Pídelas desde la ficha de un lugar o con «Solicitar ruta» en
            Rutas.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link href="/lugares" className={buttonVariants({ variant: "outline", size: "sm" })}>
              Ir a Lugares
            </Link>
            <Link href="/rutas" className={buttonVariants({ variant: "outline", size: "sm" })}>
              Ir a Rutas
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <ul className="flex flex-col gap-3">
        {items.map((item) => (
          <li key={item.id}>
            <Card>
              <CardContent className="flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  {item.kind === "route" ? (
                    <span className="font-medium">
                      Ruta · {item.brief?.area.name ?? "Sin zona"}
                    </span>
                  ) : item.place ? (
                    <Link
                      href={`/lugares/${item.place.slug}`}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {item.place.name}
                    </Link>
                  ) : null}
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${STATUS_CLASS[item.status]}`}
                  >
                    {REQUEST_STATUS_LABEL[item.status]}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {REQUEST_KIND_LABEL[item.kind]}
                  {item.kind === "route"
                    ? `${item.brief ? ` · ${formatRouteBrief(item.brief)}` : ""}${item.place ? ` · Desde ${item.place.name}` : ""}`
                    : item.guide
                      ? ` · ${item.guide.title}`
                      : ""}
                </p>
                {item.note ? <p className="text-sm">{item.note}</p> : null}
                {item.kind === "route" && item.status === "done" ? (
                  item.route ? (
                    <div className="self-start">
                      <Link
                        href={`/rutas/${item.route.id}`}
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                      >
                        Ver ruta: {item.route.name}
                      </Link>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">La ruta ya no está disponible.</p>
                  )
                ) : null}
                {item.status === "failed" && item.error ? (
                  <p className="text-sm text-destructive">{item.error}</p>
                ) : null}
                <p className="text-xs text-muted-foreground">
                  Solicitada el {dateFmt.format(item.createdAt)}
                  {item.completedAt ? ` · Completada el ${dateFmt.format(item.completedAt)}` : ""}
                </p>
                {item.status === "pending" ? (
                  <div className="self-start">
                    <CancelRequestButton id={item.id} />
                  </div>
                ) : null}
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
      {nextCursor || parsed ? (
        <div className="flex flex-wrap gap-2">
          {nextCursor ? (
            <Link
              href={`/solicitudes?cursor=${encodeURIComponent(nextCursor)}`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Ver más antiguas
            </Link>
          ) : null}
          {parsed ? (
            <Link href="/solicitudes" className={buttonVariants({ variant: "ghost", size: "sm" })}>
              Volver al inicio
            </Link>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
