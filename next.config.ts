import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  async redirects() {
    return [{ source: "/", destination: "/mapa", permanent: false }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          // Solo anti-clickjacking. Una CSP completa necesitaría nonces por request (incompatible
          // con el shell estático de cacheComponents); ver docs/architecture.md#cabeceras-de-seguridad.
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          {
            key: "Permissions-Policy",
            // geolocation=(self): el seguimiento de rutas usará la ubicación del propio origen.
            value: "camera=(), microphone=(), geolocation=(self), payment=(), usb=(), browsing-topics=()",
          },
        ],
      },
      {
        // /sw.js recibe también las cabeceras globales de arriba (incl. CSP frame-ancestors 'none', inocua para un worker). No añadir aquí connect-src/default-src: la CSP del script del SW limitaría sus fetch (audio en Vercel Blob).
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
