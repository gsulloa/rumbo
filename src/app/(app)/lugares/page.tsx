import { Suspense } from "react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { LibraryList } from "@/components/places/library-list";
import { LibrarySearch } from "@/components/places/library-search";
import { libraryHref, parseLibraryFilters, type LibraryFilters } from "@/lib/library";
import { requireUser } from "@/server/auth";
import { getLibrary, LIBRARY_LIMIT } from "@/server/library";

export const metadata = { title: "Lugares" };

export default function LugaresPage({ searchParams }: PageProps<"/lugares">) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Lugares</h1>
        <Link href="/solicitudes" className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Solicitudes
        </Link>
      </div>
      <Suspense fallback={<LibrarySkeleton />}>
        <LibraryContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function LibrarySkeleton() {
  return (
    <div className="flex flex-col gap-2">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-16 animate-pulse rounded-lg bg-muted" />
      ))}
    </div>
  );
}

function FilterGroup({
  label,
  options,
}: {
  label: string;
  options: Array<{ label: string; href: string; active: boolean }>;
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-2 overflow-x-auto">
      {options.map((o) => (
        <Link
          key={o.label}
          href={o.href}
          aria-current={o.active ? "true" : undefined}
          className={buttonVariants({ variant: o.active ? "default" : "outline", size: "sm" })}
        >
          {o.label}
        </Link>
      ))}
    </div>
  );
}

async function LibraryContent({
  searchParams,
}: {
  searchParams: PageProps<"/lugares">["searchParams"];
}) {
  const filters: LibraryFilters = parseLibraryFilters(await searchParams);
  const userId = await requireUser();
  const { items, stats, truncated } = await getLibrary(userId, filters);
  const nf = new Intl.NumberFormat("es-CL");

  if (stats.total === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col gap-3 text-sm">
          <p className="font-medium">Todavía no tienes lugares.</p>
          <p className="text-muted-foreground">
            Importa lugares y audioguías desde JSON con <code>pnpm content-import</code> (ver{" "}
            <code>docs/content-format.md</code>) o agrega lugares desde el mapa en «Explorar todo».
          </p>
          <Link
            href="/mapa?modo=todo"
            className={buttonVariants({ variant: "outline", size: "sm" }) + " self-start"}
          >
            Ir a Explorar todo
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <p className="text-sm text-muted-foreground">
        {nf.format(stats.visited)} de {nf.format(stats.total)} visitados ·{" "}
        {nf.format(stats.withGuide)} con audioguía
      </p>
      <LibrarySearch initialQuery={filters.q ?? ""} />
      <nav aria-label="Filtros" className="flex flex-col gap-2">
        <FilterGroup
          label="Audioguía"
          options={[
            {
              label: "Todos",
              href: libraryHref(filters, { guide: undefined }),
              active: !filters.guide,
            },
            {
              label: "Con audioguía",
              href: libraryHref(filters, { guide: "con" }),
              active: filters.guide === "con",
            },
            {
              label: "Sin audioguía",
              href: libraryHref(filters, { guide: "sin" }),
              active: filters.guide === "sin",
            },
          ]}
        />
        <FilterGroup
          label="Estado"
          options={[
            {
              label: "Todos",
              href: libraryHref(filters, { status: undefined }),
              active: !filters.status,
            },
            {
              label: "Pendientes",
              href: libraryHref(filters, { status: "pendientes" }),
              active: filters.status === "pendientes",
            },
            {
              label: "Visitados",
              href: libraryHref(filters, { status: "visitados" }),
              active: filters.status === "visitados",
            },
          ]}
        />
      </nav>
      {items.length === 0 ? (
        <div className="flex flex-col items-start gap-2 text-sm">
          <p className="text-muted-foreground">Ningún lugar coincide con los filtros.</p>
          <Link href="/lugares" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Limpiar filtros
          </Link>
        </div>
      ) : (
        <LibraryList items={items} />
      )}
      {truncated ? (
        <p className="text-xs text-muted-foreground">
          Se muestran los primeros {nf.format(LIBRARY_LIMIT)} lugares; usa la búsqueda para
          encontrar otros.
        </p>
      ) : null}
    </>
  );
}
