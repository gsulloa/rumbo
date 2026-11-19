import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Rumbo",
    short_name: "Rumbo",
    // Mantener igual a metadata.description de layout.tsx
    description: "Descubre lugares, planifica rutas y recórrelas con audioguías.",
    lang: "es-CL",
    dir: "ltr",
    id: "/mapa",
    start_url: "/mapa",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#F8FAFC",
    theme_color: "#0F766E",
    icons: [
      { src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icons/icon-maskable.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
    ],
  };
}
