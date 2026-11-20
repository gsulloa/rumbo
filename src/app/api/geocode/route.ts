import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireUser } from "@/server/auth";
import { GeocodeUpstreamError, searchNominatim } from "@/server/geocode";
import { normalizeQuery, geocodeErrorMessage, type GeocodeResponse } from "@/lib/geocode";

const querySchema = z.object({ q: z.string().max(200) });

export async function GET(request: NextRequest) {
  // Defensa en profundidad además del proxy; el valor no se usa ni entra a la caché.
  // Fuera del try: redirect() lanza NEXT_REDIRECT.
  await requireUser();

  const parsed = querySchema.safeParse({ q: request.nextUrl.searchParams.get("q") ?? "" });
  const q = parsed.success ? normalizeQuery(parsed.data.q) : null;
  if (!q) {
    return NextResponse.json(
      { error: geocodeErrorMessage("invalid-query") },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const results = await searchNominatim(q);
    return NextResponse.json({ results } satisfies GeocodeResponse, {
      headers: { "Cache-Control": results.length > 0 ? "private, max-age=86400" : "no-store" },
    });
  } catch (e) {
    if (e instanceof GeocodeUpstreamError && e.code === "rate-limited") {
      return NextResponse.json(
        { error: geocodeErrorMessage("rate-limited") },
        { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "2" } },
      );
    }
    console.error("[geocode] upstream error", e);
    return NextResponse.json(
      { error: geocodeErrorMessage("unavailable") },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
