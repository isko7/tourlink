import Link from "next/link";
import { LogOut, Plane } from "lucide-react";
import { logout } from "@/lib/actions/auth";
import type { Actor } from "@/lib/auth/session";
import { ThemeToggle } from "./theme-toggle";
import { NavLinks } from "./nav-links";

const ROLE_LABEL = { superadmin: "Super-admin", admin: "Administrateur", user: "Utilisateur" } as const;

export function NavBar({ actor }: { actor: Actor }) {
  const links = [{ href: "/", label: "Dossiers" }];
  if (actor.isSuperadmin) links.push({ href: "/admin/agencies", label: "Agences" });
  if (actor.isSuperadmin || actor.role === "admin") links.push({ href: "/admin/users", label: "Utilisateurs" });
  const color = actor.agencyColor ? `#${actor.agencyColor}` : "var(--accent)";
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface/85 backdrop-blur">
      {/* Seule touche de couleur d'agence de l'interface */}
      <div className="h-1" style={{ background: color }} />
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
          <span className="flex size-7 items-center justify-center rounded-lg bg-accent text-accent-fg">
            <Plane className="size-4" />
          </span>
          TourLink
        </Link>
        <NavLinks links={links} />
        <div className="ml-auto flex items-center gap-1">
          <Link href="/account" className="hidden items-center gap-2 rounded-lg px-2 py-1 text-right hover:bg-surface-2 sm:flex">
            <span className="leading-tight">
              <span className="block text-sm font-medium">{actor.name}</span>
              <span className="flex items-center justify-end gap-1.5 text-xs text-muted">
                {actor.agencyShortName && <span className="size-2 rounded-full" style={{ background: color }} />}
                {actor.agencyName ?? "TourLink"} · {ROLE_LABEL[actor.role]}
                {actor.isMaster && !actor.isSuperadmin && " · master"}
              </span>
            </span>
          </Link>
          <ThemeToggle />
          <form action={logout}>
            <button
              type="submit"
              title="Se déconnecter"
              aria-label="Se déconnecter"
              className="inline-flex size-9 items-center justify-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-fg"
            >
              <LogOut className="size-4" />
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}
