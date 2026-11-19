import { ThemeToggle } from "@/components/app-shell/theme-toggle";
import { SignOutForm } from "@/components/app-shell/sign-out-form";
import { getCurrentUser } from "@/server/auth";

export async function UserMenu() {
  const user = await getCurrentUser();
  const label = user.name || user.email;
  const initial = label.charAt(0).toUpperCase();

  return (
    <div className="flex items-center gap-2">
      <ThemeToggle />
      <div className="flex size-8 items-center justify-center rounded-full bg-muted text-sm font-medium">
        {initial}
      </div>
      <div className="flex min-w-0 flex-col leading-tight">
        <span className="hidden truncate text-sm font-medium sm:block">{user.name}</span>
        <span className="hidden truncate text-xs text-muted-foreground md:block">
          {user.email}
        </span>
      </div>
      <SignOutForm />
    </div>
  );
}
