import { Suspense } from "react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { LibraryList } from "@/components/places/library-list";
import { LibrarySearch } from "@/components/places/library-search";
import { libraryHref, parseLibraryFilters, type LibraryFilters } from "@/lib/library";
import { requireUser } from "@/server/auth";
import { getCatalog, getLibrary, LIBRARY_LIMIT } from "@/server/library";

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
  const nf = new Intl.NumberFormat("es-CL");

  const viewTabs = (
    <FilterGroup
      label="Vista"
      options={[
        {
          label: "Guardados",
          href: libraryHref(filters, { view: undefined, guide: undefined }),
          active: !filters.view,
        },
        {
          label: "Catálogo",
          href: libraryHref(filters, { view: "catalogo", guide: undefined }),
          active: filters.view === "catalogo",
        },
      ]}
    />
  );

  if (filters.view === "catalogo") {
    const { items, total, truncated } = await getCatalog(userId, filters);
    return (
      <>
        {viewTabs}
        <p className="text-sm text-muted-foreground">
          {nf.format(total)} lugares con audioguía en el catálogo
        </p>
        <LibrarySearch initialQuery={filters.q ?? ""} />
        <nav aria-label="Filtros" className="flex flex-col gap-2">
          <FilterGroup
            label="Estado"
            options={[
              {
                label: "Todos",
                href: libraryHref(filters, { status: undefined, guide: undefined }),
                active: !filters.status,
              },
              {
                label: "Pendientes",
                href: libraryHref(filters, { status: "pendientes", guide: undefined }),
                active: filters.status === "pendientes",
              },
              {
                label: "Visitados",
                href: libraryHref(filters, { status: "visitados", guide: undefined }),
                active: filters.status === "visitados",
              },
            ]}
          />
        </nav>
        {items.length === 0 ? (
          <div className="flex flex-col items-start gap-2 text-sm">
            <p className="text-muted-foreground">Ningún lugar coincide con los filtros.</p>
            <Link
              href="/lugares?ver=catalogo"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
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

  const { items, stats, truncated } = await getLibrary(userId, filters);

  if (stats.total === 0) {
    return (
      <>
        {viewTabs}
        <Card>
          <CardContent className="flex flex-col gap-3 text-sm">
            <p className="font-medium">Todavía no tienes lugares guardados.</p>
            <p className="text-muted-foreground">
              Guarda lugares del catálogo de audioguías o agrégalos desde el mapa en «Explorar
              todo».
            </p>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/lugares?ver=catalogo"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Ver el catálogo
              </Link>
              <Link
                href="/mapa?modo=todo"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Ir a Explorar todo
              </Link>
            </div>
          </CardContent>
        </Card>
      </>
    );
  }

  return (
    <>
      {viewTabs}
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
