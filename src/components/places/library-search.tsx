"use client";

import { useEffect, useRef, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { Input } from "@/components/ui/input";

export function LibrarySearch({ initialQuery }: { initialQuery: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  function onChange(value: string) {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const params = new URLSearchParams(searchParams.toString());
      const q = value.trim();
      if (q) params.set("q", q);
      else params.delete("q");
      const s = params.toString();
      startTransition(() => router.replace(s ? `/lugares?${s}` : "/lugares", { scroll: false }));
    }, 300);
  }

  return (
    <form role="search" onSubmit={(e) => e.preventDefault()} className="relative">
      <Input
        type="search"
        aria-label="Buscar por nombre"
        placeholder="Buscar por nombre"
        defaultValue={initialQuery}
        maxLength={100}
        onChange={(e) => onChange(e.target.value)}
      />
      {isPending ? (
        <LoaderCircle className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
      ) : null}
    </form>
  );
}
