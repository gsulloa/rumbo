import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import type { AudioVariant } from "../../../src/db/schema.ts";
import { ImportError } from "./errors.ts";

/** Pathname inmutable: cambia solo si cambia el contenido del MP3. */
export function blobPathname(guideSlug: string, variant: AudioVariant, sha256: string): string {
  return `audio/${guideSlug}/${variant}-${sha256.slice(0, 8)}.mp3`;
}

export async function sha256File(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

export async function audioDurationSeconds(path: string): Promise<number> {
  const { parseFile } = await import("music-metadata");
  const meta = await parseFile(path, { duration: true });
  const duration = meta.format.duration;
  if (duration === undefined || !(duration > 0)) {
    throw new ImportError("write", `No se pudo leer la duración de ${path}`);
  }
  return Math.round(duration);
}

export async function uploadAudio(
  path: string,
  pathname: string,
  token: string,
): Promise<{ url: string }> {
  const { put } = await import("@vercel/blob");
  const blob = await put(pathname, await readFile(path), {
    access: "public",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "audio/mpeg",
    cacheControlMaxAge: 31536000,
    token,
  });
  return { url: blob.url };
}
