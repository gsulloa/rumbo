import { notFound } from "next/navigation";
import { DevAudioDemo } from "./dev-audio-demo";

export const metadata = { title: "Audio (dev)" };

export default function DevAudioPage() {
  const enabled =
    process.env.VERCEL_ENV !== "production" ||
    process.env.RUMBO_DEV_PAGES === "1";
  if (!enabled) notFound();

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Reproductor (prueba)</h1>
        <p className="text-sm text-muted-foreground">
          Página de desarrollo para probar el reproductor de audioguías con
          audios sintéticos o una URL propia.
        </p>
      </div>
      <DevAudioDemo />
    </div>
  );
}
