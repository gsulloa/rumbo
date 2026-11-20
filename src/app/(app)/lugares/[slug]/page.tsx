import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Route as RouteIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { GuideMarkdown } from "@/components/markdown/guide-markdown";
import { AddToTripButton } from "@/components/places/add-to-trip-button";
import { DirectionsLink } from "@/components/places/directions-link";
import { PlaceGuidePlayer } from "@/components/places/place-guide-player";
import { RequestContentButton } from "@/components/places/request-content-button";
import { PlaceMiniMap } from "@/components/places/place-mini-map";
import { SavePlaceButton } from "@/components/places/save-place-button";
import { SiteQueue } from "@/components/places/site-queue";
import { StopPlayButton } from "@/components/places/stop-play-button";
import { hasCurrentLongAudio, openRequestFor } from "@/lib/content-requests";
import { formatAudioMinutes } from "@/lib/guide-track";
import { isHttpsUrl, mergeSources } from "@/lib/library";
import { siteQueueTracks, splitSiteGuides, stopDuration } from "@/lib/site-stops";
import { requireUser } from "@/server/auth";
import { getPlaceDetail } from "@/server/guides";

export const metadata = { title: "Lugar" };

function durationLabel(d: { seconds: number; estimated: boolean }): string {
  return `${d.estimated ? "≈ " : ""}${formatAudioMinutes(d.seconds)}`;
}

export default function PlacePage({ params }: PageProps<"/lugares/[slug]">) {
  return (
    <Suspense fallback={<PlaceSkeleton />}>
      <PlaceContent params={params} />
    </Suspense>
  );
}

function PlaceSkeleton() {
  return (
    <div className="flex max-w-2xl flex-col gap-3">
      <div className="h-8 w-2/3 animate-pulse rounded-lg bg-muted" />
      <div className="h-24 animate-pulse rounded-lg bg-muted" />
      <div className="h-48 animate-pulse rounded-lg bg-muted" />
    </div>
  );
}

async function PlaceContent({ params }: { params: PageProps<"/lugares/[slug]">["params"] }) {
  const { slug } = await params;
  const userId = await requireUser();
  let key = slug;
  try {
    key = decodeURIComponent(slug);
  } catch {
    // slug malformado: se usa tal cual y getPlaceDetail lo rechaza
  }
  const place = await getPlaceDetail(userId, key);
  if (!place) notFound();

  const { overview: guide, stops } = splitSiteGuides(place.guides);
  const photos = place.photos.filter((p) => isHttpsUrl(p.url));
  const sources = mergeSources(place.sources, guide?.sources ?? [], ...stops.map((s) => s.sources));
  const queueTracks = siteQueueTracks(place.name, guide, stops);
  const stopDurations = stops.map(stopDuration);
  const stopsTotal = durationLabel({
    seconds: stopDurations.reduce((sum, d) => sum + d.seconds, 0),
    estimated: stopDurations.some((d) => d.estimated),
  });
  const summary = place.summary ?? guide?.summary;
  const place2 = [place.city, place.country].filter(Boolean).join(", ");
  const reqState = (kind: "guide" | "stops" | "audio", guideId?: string) => {
    const o = openRequestFor(place.openRequests, kind, guideId);
    return { open: !!o, mine: o?.mine ?? true, status: o?.status };
  };

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <Link
        href="/lugares"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Lugares
      </Link>

      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">{place.name}</h1>
        {place2 ? <p className="text-sm text-muted-foreground">{place2}</p> : null}
        {place.categories.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5">
            {place.categories.map((c) => (
              <li key={c} className="rounded-full bg-muted px-2 py-0.5 text-xs">
                {c}
              </li>
            ))}
          </ul>
        ) : null}
        <p className="text-sm text-muted-foreground">
          {place.lastVisitAt
            ? `Visitado el ${new Intl.DateTimeFormat("es-CL", { dateStyle: "medium" }).format(place.lastVisitAt)}`
            : "Pendiente"}
        </p>
        {summary ? <p>{summary}</p> : null}
        <div className="flex flex-wrap gap-2">
          <SavePlaceButton key={String(place.saved)} placeId={place.id} saved={place.saved} />
          <AddToTripButton placeId={place.id} name={place.name} />
          <DirectionsLink lat={place.lat} lng={place.lng} />
          <Link
            href={`/rutas/solicitar?desde=${place.id}`}
            className={buttonVariants({ variant: "outline" })}
          >
            <RouteIcon /> Solicitar una ruta desde aquí
          </Link>
        </div>
      </header>

      {guide ? (
        <>
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold">Audioguía</h2>
            <PlaceGuidePlayer
              guideId={guide.id}
              guideTitle={guide.title}
              placeName={place.name}
              audios={guide.audios}
              scriptLong={guide.scriptLong}
              scriptShort={guide.scriptShort}
            />
            {!hasCurrentLongAudio(guide) ? (
              <RequestContentButton
                kind="audio"
                placeId={place.id}
                guideId={guide.id}
                {...reqState("audio", guide.id)}
                label="Solicitar audio"
              />
            ) : null}
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">Historia</h2>
            <GuideMarkdown>{guide.body}</GuideMarkdown>
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">¿Falta algo?</h2>
            <div className="flex flex-wrap gap-2">
              <RequestContentButton
                kind="guide"
                withNote
                placeId={place.id}
                {...reqState("guide")}
                label="Solicitar ampliar la guía"
              />
              {stops.length === 0 ? (
                <RequestContentButton
                  kind="stops"
                  withNote
                  placeId={place.id}
                  {...reqState("stops")}
                  label="Solicitar puntos internos"
                />
              ) : null}
            </div>
          </section>
        </>
      ) : stops.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-3 text-sm text-muted-foreground">
            Sin audioguía todavía.
            <RequestContentButton
              kind="guide"
              withNote
              placeId={place.id}
              {...reqState("guide")}
              label="Solicitar guía"
            />
          </CardContent>
        </Card>
      ) : null}

      {stops.length > 0 ? (
        <section className="flex flex-col gap-3" aria-labelledby="dentro-del-sitio">
          <h2 id="dentro-del-sitio" className="text-lg font-semibold">
            Dentro del sitio
          </h2>
          <p className="text-sm text-muted-foreground">
            {stops.length === 1 ? "1 punto" : `${stops.length} puntos`} · orden recomendado ·{" "}
            {stopsTotal}
          </p>
          <ol className="flex flex-col gap-3">
            {stops.map((s, i) => {
              const stopTrack = siteQueueTracks(place.name, null, [s])[0];
              const label = durationLabel(stopDurations[i]);
              return (
                <li key={s.id}>
                  <Card>
                    <CardContent className="flex flex-col gap-2">
                      <div className="flex items-start gap-3">
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-medium">
                          {i + 1}
                        </span>
                        <div className="flex flex-col gap-1">
                          <h3 className="font-medium">{s.title}</h3>
                          <p className="text-sm text-muted-foreground">{s.summary}</p>
                        </div>
                      </div>
                      {stopTrack ? (
                        <StopPlayButton track={stopTrack} durationLabel={label} />
                      ) : (
                        <>
                          <p className="text-sm text-muted-foreground">
                            Audio pendiente · {label} de lectura
                          </p>
                          <div className="self-start">
                            <RequestContentButton
                              kind="audio"
                              placeId={place.id}
                              guideId={s.id}
                              {...reqState("audio", s.id)}
                              label="Solicitar audio"
                            />
                          </div>
                        </>
                      )}
                      <details className="text-sm">
                        <summary className="flex min-h-11 cursor-pointer items-center font-medium">
                          Leer el texto
                        </summary>
                        <GuideMarkdown>{s.body}</GuideMarkdown>
                      </details>
                    </CardContent>
                  </Card>
                </li>
              );
            })}
          </ol>
        </section>
      ) : null}

      {photos.length > 0 ? (
        <section className="flex flex-col gap-3">
          {photos.map((photo) => (
            <figure key={photo.url} className="flex flex-col gap-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- imágenes remotas sin next/image (cuota de optimización de Vercel Hobby) */}
              <img
                src={photo.url}
                alt={place.name}
                loading="lazy"
                decoding="async"
                className="aspect-[4/3] w-full rounded-lg object-cover"
              />
              {photo.credit || photo.license ? (
                <figcaption className="text-xs text-muted-foreground">
                  {[photo.credit, photo.license].filter(Boolean).join(" · ")}
                </figcaption>
              ) : null}
            </figure>
          ))}
        </section>
      ) : null}

      <PlaceMiniMap id={place.id} name={place.name} lat={place.lat} lng={place.lng} />

      {sources.length > 0 || place.origin === "osm" ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">Fuentes</h2>
          <ul className="flex flex-col gap-1 text-sm">
            {sources.map((s) => (
              <li key={s.url}>
                <a
                  href={s.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-4"
                >
                  {s.title}
                </a>
                {s.license ? <span className="text-muted-foreground"> · {s.license}</span> : null}
              </li>
            ))}
            {place.origin === "osm" ? (
              <li className="text-muted-foreground">
                Datos del lugar:{" "}
                <a
                  href="https://www.openstreetmap.org/copyright"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-4"
                >
                  © OpenStreetMap contributors (ODbL)
                </a>
              </li>
            ) : null}
          </ul>
        </section>
      ) : null}
      {queueTracks.length >= 2 ? <SiteQueue tracks={queueTracks} /> : null}
    </div>
  );
}
