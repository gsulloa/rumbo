"use client";

import { useEffect } from "react";

export function ServiceWorkerRegister(): null {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // En `next dev` un SW interfiere con HMR; se activa con NEXT_PUBLIC_ENABLE_SW=1.
    if (process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_ENABLE_SW !== "1") return;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .catch((err) => console.error("No se pudo registrar el service worker", err));
  }, []);
  return null;
}
