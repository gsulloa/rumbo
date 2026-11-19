import { notFound } from "next/navigation";
import { MapPlayground } from "./playground";

function devPagesEnabled(): boolean {
  const vercelEnv = process.env.VERCEL_ENV;
  if (vercelEnv) return vercelEnv !== "production";
  return process.env.NODE_ENV !== "production";
}

export const metadata = { title: "Mapa (dev)" };

export default function DevMapaPage() {
  if (!devPagesEnabled()) notFound();
  return <MapPlayground />;
}
