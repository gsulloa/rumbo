"use client";

import { useEffect, useState } from "react";
import { getCachedUrls, isOfflineSupported } from "@/lib/offline-audio";

export function useAudioCached(urls: readonly string[]): boolean {
  const [cached, setCached] = useState(false);
  const key = urls.join("|");
  useEffect(() => {
    if (!isOfflineSupported()) return;
    let cancelled = false;
    getCachedUrls(key ? key.split("|") : [])
      .then((s) => {
        if (!cancelled) setCached(s.size > 0);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [key]);
  return cached;
}
