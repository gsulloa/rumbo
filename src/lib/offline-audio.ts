import {
  OFFLINE_AUDIO_CACHE,
  OFFLINE_REGISTRY_KEY,
  parseOfflineRegistry,
  urlsToRemove,
  withTrip,
  withoutTrip,
  type OfflineRegistry,
  type TripAudioEntry,
} from "./offline-set.ts";

export type DownloadProgress = {
  doneFiles: number;
  totalFiles: number;
  doneBytes: number;
  totalBytes: number;
};

export function isOfflineSupported(): boolean {
  return typeof window !== "undefined" && "caches" in window && "serviceWorker" in navigator;
}

export function readRegistry(): OfflineRegistry {
  try {
    const raw = window.localStorage.getItem(OFFLINE_REGISTRY_KEY);
    return raw ? parseOfflineRegistry(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export function writeRegistry(reg: OfflineRegistry): boolean {
  try {
    window.localStorage.setItem(OFFLINE_REGISTRY_KEY, JSON.stringify(reg));
    return true;
  } catch {
    // Safari privado / cuota: el registro es best-effort.
    return false;
  }
}

export async function getCachedUrls(urls: readonly string[]): Promise<Set<string>> {
  const cache = await caches.open(OFFLINE_AUDIO_CACHE);
  const found = new Set<string>();
  await Promise.all(
    urls.map(async (url) => {
      if (await cache.match(url, { ignoreVary: true })) found.add(url);
    }),
  );
  return found;
}

export async function isTripDownloaded(urls: readonly string[]): Promise<boolean> {
  const cached = await getCachedUrls(urls);
  return urls.every((u) => cached.has(u));
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

export async function estimateUsage(): Promise<{ usage: number; quota: number } | null> {
  try {
    const est = await navigator.storage?.estimate?.();
    if (!est || est.usage === undefined || est.quota === undefined) return null;
    return { usage: est.usage, quota: est.quota };
  } catch {
    return null;
  }
}

let activeDownload: AbortController | null = null;

/** La clave solo desaparece en clearOfflineUserData (cierre de sesión, cualquier pestaña). */
function registryPurged(): boolean {
  try {
    return window.localStorage.getItem(OFFLINE_REGISTRY_KEY) === null;
  } catch {
    return false;
  }
}

const CANCELLED = "Descarga cancelada.";

export async function downloadTripAudio(
  tripId: string,
  entries: readonly TripAudioEntry[],
  onProgress: (p: DownloadProgress) => void,
): Promise<void> {
  activeDownload?.abort();
  const controller = new AbortController();
  activeDownload = controller;
  try {
    void requestPersistentStorage();
    const urls = entries.map((e) => e.url);
    // Antes de bajar: así «Quitar descarga» también limpia descargas parciales.
    const tracked = writeRegistry(withTrip(readRegistry(), tripId, urls));
    // Sin registro escrito (Safari privado) solo cuenta el aborto local.
    const cancelled = () => controller.signal.aborted || (tracked && registryPurged());

    const cache = await caches.open(OFFLINE_AUDIO_CACHE);
    const cached = await getCachedUrls(urls);
    const totalBytes = entries.reduce((s, e) => s + e.bytes, 0);
    let doneFiles = 0;
    let doneBytes = 0;
    for (const e of entries) {
      if (cached.has(e.url)) {
        doneFiles += 1;
        doneBytes += e.bytes;
      }
    }
    const emit = () => onProgress({ doneFiles, totalFiles: entries.length, doneBytes, totalBytes });
    emit();

    for (const e of entries) {
      if (cached.has(e.url)) continue;
      try {
        if (cancelled()) throw new Error(CANCELLED);
        const res = await fetch(e.url, {
          mode: "cors",
          credentials: "omit",
          signal: controller.signal,
        });
        if (!res.ok || res.type === "opaque") {
          throw new Error("No se pudo descargar un audio (" + res.status + ").");
        }
        await cache.put(e.url, res);
        if (cancelled()) {
          await cache.delete(e.url).catch(() => {});
          throw new Error(CANCELLED);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          throw new Error(CANCELLED);
        }
        if (err instanceof DOMException && err.name === "QuotaExceededError") {
          throw new Error("No hay espacio suficiente en el dispositivo.");
        }
        if (err instanceof TypeError) {
          throw new Error("Sin conexión: la descarga quedó incompleta.");
        }
        throw err;
      }
      doneFiles += 1;
      doneBytes += e.bytes;
      emit();
    }
  } finally {
    if (activeDownload === controller) activeDownload = null;
  }
}

function postToServiceWorker(message: { type: string; urls?: string[] }): void {
  try {
    navigator.serviceWorker?.controller?.postMessage(message);
  } catch {
    // best-effort: sin SW no hay memo que invalidar.
  }
}

export async function removeTripAudio(
  tripId: string,
  currentUrls: readonly string[],
): Promise<number> {
  const reg = readRegistry();
  const toDelete = urlsToRemove(reg, tripId, currentUrls);
  const cache = await caches.open(OFFLINE_AUDIO_CACHE);
  let removed = 0;
  for (const url of toDelete) {
    if (await cache.delete(url)) removed += 1;
  }
  postToServiceWorker({ type: "rumbo:forget-audio", urls: [...toDelete] });
  writeRegistry(withoutTrip(reg, tripId));
  return removed;
}

/** Nombre de la caché de HTML de páginas del SW (public/sw.js → PAGES_CACHE). */
const OFFLINE_PAGES_CACHE = "rumbo-pages-v1";

/**
 * Borra todo dato de usuario guardado en el dispositivo (páginas, audios y registro de
 * descargas). Se llama al cerrar sesión; funciona aunque el SW no esté registrado. Aborta la
 * descarga activa de esta pestaña; las de otras pestañas se cortan al ver que el registro desapareció.
 */
export async function clearOfflineUserData(): Promise<void> {
  activeDownload?.abort();
  activeDownload = null;
  postToServiceWorker({ type: "rumbo:purge" });
  try {
    if (typeof caches !== "undefined") {
      await Promise.all([
        caches.delete(OFFLINE_PAGES_CACHE),
        caches.delete(OFFLINE_AUDIO_CACHE),
      ]);
    }
  } catch {
    // best-effort: no bloquear el cierre de sesión.
  }
  try {
    window.localStorage.removeItem(OFFLINE_REGISTRY_KEY);
  } catch {
    // ignorar
  }
}
