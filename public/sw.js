/* Service worker de Rumbo (RB-10). Clásico, sin build ni importaciones. */
const SHELL_CACHE = "rumbo-shell-v1";
const PAGES_CACHE = "rumbo-pages-v1";
const STATIC_CACHE = "rumbo-static-v1";
const AUDIO_CACHE = "rumbo-audio-v1"; // = OFFLINE_AUDIO_CACHE (src/lib/offline-set.ts). NUNCA renombrar.
const CURRENT_CACHES = [SHELL_CACHE, PAGES_CACHE, STATIC_CACHE, AUDIO_CACHE];
const PRECACHE_URLS = ["/offline", "/manifest.webmanifest", "/icons/icon.svg"];
const MAX_PAGES = 30;
const MAX_STATIC = 200;
const PURGE_BLOCK_MS = 10000;
const BLOB_HOST_SUFFIX = ".public.blob.vercel-storage.com";

// Copia de src/lib/range.ts; src/lib/sw-script.test.ts verifica la paridad.
function parseRange(header, size) {
  if (!header) return null;
  const text = header.trim();
  if (!/^bytes=/i.test(text)) return null;
  if (text.includes(",")) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(text);
  if (!match) return null;
  const a = match[1];
  const b = match[2];
  if (a === "" && b === "") return null;
  if (size <= 0) return "unsatisfiable";
  if (a === "") {
    const n = Number(b);
    if (n === 0) return "unsatisfiable";
    return { start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(a);
  if (b === "") {
    if (start >= size) return "unsatisfiable";
    return { start: start, end: size - 1 };
  }
  const end = Number(b);
  if (start > end) return null;
  if (start >= size) return "unsatisfiable";
  return { start: start, end: Math.min(end, size - 1) };
}

function rangeResponseFromBlob(blob, contentType, rangeHeader) {
  const size = blob.size;
  const r = parseRange(rangeHeader, size);
  if (r === null) {
    return new Response(blob, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(size),
        "Accept-Ranges": "bytes",
      },
    });
  }
  if (r === "unsatisfiable") {
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": "bytes */" + size },
    });
  }
  return new Response(blob.slice(r.start, r.end + 1), {
    status: 206,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(r.end - r.start + 1),
      "Content-Range": "bytes " + r.start + "-" + r.end + "/" + size,
      "Accept-Ranges": "bytes",
    },
  });
}

function cachesToDelete(names) {
  return names.filter((n) => n.startsWith("rumbo-") && !CURRENT_CACHES.includes(n));
}

function isAudioRequest(request, url) {
  return request.destination === "audio" || url.hostname.endsWith(BLOB_HOST_SUFFIX);
}

function shouldCachePage(url, response) {
  return (
    response.ok &&
    response.type === "basic" &&
    !response.redirected &&
    !url.pathname.startsWith("/auth") &&
    !url.pathname.startsWith("/api") &&
    url.pathname !== "/offline"
  );
}

async function trimCache(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((k) => cache.delete(k)));
}

// Memo de un solo blob: Safari pide muchos trozos Range del mismo archivo.
let lastAudio = null; // { url, blob, type }

// Tras un purge (cierre de sesión) se bloquean escrituras en PAGES_CACHE durante PURGE_BLOCK_MS.
// Vive en memoria a propósito: el navegador no termina el SW mientras haya un fetch con
// respondWith/waitUntil pendiente, y las navegaciones posteriores al logout no tienen sesión
// (redirect o /auth, excluidas por shouldCachePage). AUDIO_CACHE la escribe solo el cliente
// (downloadTripAudio), que se aborta en clearOfflineUserData.
let purgeUntil = 0;

function isPurging() {
  return Date.now() < purgeUntil;
}

function forgetAudio(urls) {
  if (lastAudio && (!urls || urls.includes(lastAudio.url))) lastAudio = null;
}

function sizeMismatch(res, memo) {
  const n = res.headers.get("content-length");
  return n !== null && Number(n) !== memo.blob.size;
}

async function handleAudio(request) {
  const cache = await caches.open(AUDIO_CACHE);
  const cached = await cache.match(request.url, { ignoreVary: true });
  if (!cached) return fetch(request);
  if (!lastAudio || lastAudio.url !== request.url || sizeMismatch(cached, lastAudio)) {
    lastAudio = {
      url: request.url,
      blob: await cached.blob(),
      type: cached.headers.get("content-type") || "audio/mpeg",
    };
  }
  return rangeResponseFromBlob(lastAudio.blob, lastAudio.type, request.headers.get("range"));
}

async function handleNavigation(event, url) {
  try {
    const res = await fetch(event.request);
    if (shouldCachePage(url, res)) {
      const copy = res.clone();
      event.waitUntil(
        caches
          .open(PAGES_CACHE)
          .then((c) => (isPurging() ? undefined : c.put(event.request, copy)))
          .then(() => trimCache(PAGES_CACHE, MAX_PAGES)),
      );
    }
    return res;
  } catch {
    return (
      (await caches.match(event.request, { cacheName: PAGES_CACHE })) ||
      (await caches.match("/offline", { cacheName: SHELL_CACHE })) ||
      Response.error()
    );
  }
}

async function cacheFirst(event, cacheName, max) {
  const cached = await caches.match(event.request, { cacheName: cacheName });
  if (cached) return cached;
  const res = await fetch(event.request);
  if (res.ok) {
    const copy = res.clone();
    event.waitUntil(
      caches
        .open(cacheName)
        .then((c) => c.put(event.request, copy))
        .then(() => (max ? trimCache(cacheName, max) : undefined)),
    );
  }
  return res;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((c) => c.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(cachesToDelete(names).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (isAudioRequest(request, url)) {
    event.respondWith(handleAudio(request));
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(event, url));
    return;
  }
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(event, STATIC_CACHE, MAX_STATIC));
    return;
  }
  if (PRECACHE_URLS.includes(url.pathname)) {
    event.respondWith(cacheFirst(event, SHELL_CACHE, 0));
  }
});

// Mensajes de src/lib/offline-audio.ts (Quitar descarga / cerrar sesión).
self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data.type !== "string") return;
  if (data.type === "rumbo:forget-audio" && Array.isArray(data.urls)) {
    forgetAudio(data.urls);
    return;
  }
  if (data.type === "rumbo:purge") {
    purgeUntil = Date.now() + PURGE_BLOCK_MS;
    forgetAudio(null);
    event.waitUntil(Promise.all([caches.delete(PAGES_CACHE), caches.delete(AUDIO_CACHE)]));
  }
});
