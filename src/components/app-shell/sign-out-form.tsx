"use client";

import { LogOut } from "lucide-react";
import { signOutAction } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import { clearOfflineUserData } from "@/lib/offline-audio";

/** Limpia páginas/audios/registro offline del usuario antes de cerrar sesión. */
export function SignOutForm() {
  async function action() {
    await clearOfflineUserData();
    await signOutAction();
  }

  return (
    <form action={action}>
      <Button type="submit" variant="ghost" size="sm" aria-label="Cerrar sesión">
        <LogOut />
        <span className="hidden sm:inline">Cerrar sesión</span>
      </Button>
    </form>
  );
}
