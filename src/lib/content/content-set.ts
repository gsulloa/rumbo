import type { ContentError } from "./common.ts";
import { parseGuideContent, type GuideContent } from "./guide-content.ts";
import { parsePlaceContent, type PlaceContent } from "./place-content.ts";
import { parseRouteContent, type RouteContent } from "./route-content.ts";

export type ContentFile = { file: string; data: unknown };
export type ContentSetInput = {
  places: ContentFile[];
  guides: ContentFile[];
  routes: ContentFile[];
};
export type ContentSet = {
  places: PlaceContent[];
  guides: GuideContent[];
  routes: RouteContent[];
};
export type ContentSetResult =
  | ({ ok: true } & ContentSet)
  | { ok: false; errors: ContentError[] };

type Parsed<T> = { file: string; value: T };

function norm(file: string): string {
  return file.replace(/\\/g, "/");
}

export function validateContentSet(input: ContentSetInput): ContentSetResult {
  const errors: ContentError[] = [];
  const err = (file: string, path: string, message: string) =>
    errors.push({ file, path, message });

  // 1. Parse
  const places: Parsed<PlaceContent>[] = [];
  const guides: Parsed<GuideContent>[] = [];
  const routes: Parsed<RouteContent>[] = [];
  for (const f of input.places) {
    const r = parsePlaceContent(f.data, f.file);
    if (r.ok) places.push({ file: f.file, value: r.value });
    else errors.push(...r.errors);
  }
  for (const f of input.guides) {
    const r = parseGuideContent(f.data, f.file);
    if (r.ok) guides.push({ file: f.file, value: r.value });
    else errors.push(...r.errors);
  }
  for (const f of input.routes) {
    const r = parseRouteContent(f.data, f.file);
    if (r.ok) routes.push({ file: f.file, value: r.value });
    else errors.push(...r.errors);
  }

  // 2. Carpeta <-> slug
  for (const p of places) {
    const m = /places\/([^/]+)\/place\.json$/.exec(norm(p.file));
    if (m && m[1] !== p.value.slug) {
      err(p.file, "slug", `El slug '${p.value.slug}' no coincide con la carpeta '${m[1]}'`);
    }
  }
  for (const g of guides) {
    const m = /places\/([^/]+)\/guide\.([a-z]{2})\.json$/.exec(norm(g.file));
    if (m) {
      if (m[1] !== g.value.placeSlug) {
        err(g.file, "placeSlug", `El placeSlug '${g.value.placeSlug}' no coincide con la carpeta '${m[1]}'`);
      }
      if (m[2] !== g.value.language) {
        err(g.file, "language", `El idioma '${g.value.language}' no coincide con el archivo '${m[2]}'`);
      }
    }
  }
  for (const r of routes) {
    const m = /routes\/([^/]+)\.json$/.exec(norm(r.file));
    if (m && m[1] !== r.value.slug) {
      err(r.file, "slug", `El slug '${r.value.slug}' no coincide con el archivo '${m[1]}'`);
    }
  }

  // 3. Duplicados
  const placeBySlug = new Map<string, Parsed<PlaceContent>>();
  for (const p of places) {
    const prev = placeBySlug.get(p.value.slug);
    if (prev) err(p.file, "slug", `Slug de lugar duplicado: '${p.value.slug}' (ya usado en ${prev.file})`);
    else placeBySlug.set(p.value.slug, p);
  }
  const guideBySlug = new Map<string, Parsed<GuideContent>>();
  const guideByPlaceLang = new Map<string, Parsed<GuideContent>>();
  for (const g of guides) {
    const prev = guideBySlug.get(g.value.slug);
    if (prev) err(g.file, "slug", `Slug de guía duplicado: '${g.value.slug}' (ya usado en ${prev.file})`);
    else guideBySlug.set(g.value.slug, g);
    const key = `${g.value.placeSlug}/${g.value.language}`;
    const prevPl = guideByPlaceLang.get(key);
    if (prevPl) {
      err(g.file, "placeSlug", `Ya existe una guía '${g.value.language}' para el lugar '${g.value.placeSlug}' (en ${prevPl.file})`);
    } else guideByPlaceLang.set(key, g);
  }
  const routeBySlug = new Map<string, Parsed<RouteContent>>();
  for (const r of routes) {
    const prev = routeBySlug.get(r.value.slug);
    if (prev) err(r.file, "slug", `Slug de ruta duplicado: '${r.value.slug}' (ya usado en ${prev.file})`);
    else routeBySlug.set(r.value.slug, r);
  }

  // 4. Referencias de guía
  for (const g of guides) {
    if (!placeBySlug.has(g.value.placeSlug)) {
      err(g.file, "placeSlug", `No existe un lugar con slug '${g.value.placeSlug}'`);
    }
  }

  // 5. Ítems de ruta
  for (const r of routes) {
    const seen = new Set<string>();
    r.value.items.forEach((item, i) => {
      if (item.place !== undefined) {
        if (!placeBySlug.has(item.place)) {
          err(r.file, `items.${i}.place`, `No existe un lugar con slug '${item.place}'`);
        }
        const key = `place:${item.place}`;
        if (seen.has(key)) err(r.file, `items.${i}`, `Ítem duplicado en la ruta: '${item.place}'`);
        seen.add(key);
      } else if (item.route !== undefined) {
        if (!routeBySlug.has(item.route)) {
          err(r.file, `items.${i}.route`, `No existe una ruta con slug '${item.route}'`);
        }
        const key = `route:${item.route}`;
        if (seen.has(key)) err(r.file, `items.${i}`, `Ítem duplicado en la ruta: '${item.route}'`);
        seen.add(key);
      }
    });
  }

  // 6. Ciclos (DFS con colores)
  const color = new Map<string, 0 | 1 | 2>();
  const inCycle = new Set<string>();
  const stack: string[] = [];
  const visit = (slug: string) => {
    color.set(slug, 1);
    stack.push(slug);
    const r = routeBySlug.get(slug)!;
    r.value.items.forEach((item, i) => {
      if (item.route === undefined || !routeBySlug.has(item.route)) return;
      const c = color.get(item.route) ?? 0;
      if (c === 1) {
        const path = [...stack.slice(stack.indexOf(item.route)), item.route];
        path.forEach((s) => inCycle.add(s));
        err(r.file, `items.${i}.route`, `Ciclo de rutas: ${path.join(" → ")}`);
      } else if (c === 0) {
        visit(item.route);
      }
    });
    stack.pop();
    color.set(slug, 2);
  };
  for (const slug of routeBySlug.keys()) {
    if ((color.get(slug) ?? 0) === 0) visit(slug);
  }

  // 7. Anidamiento de un nivel
  for (const r of routes) {
    r.value.items.forEach((item, i) => {
      if (item.route === undefined) return;
      const child = routeBySlug.get(item.route);
      if (!child || inCycle.has(item.route) || inCycle.has(r.value.slug)) return;
      if (child.value.items.some((ci) => ci.route !== undefined)) {
        err(r.file, `items.${i}.route`, `La ruta '${item.route}' ya contiene rutas: solo se permite un nivel de anidamiento`);
      }
    });
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    places: places.map((p) => p.value),
    guides: guides.map((g) => g.value),
    routes: routes.map((r) => r.value),
  };
}
