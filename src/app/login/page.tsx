import { redirect } from "next/navigation";
import { getActor } from "@/lib/auth/session";
import { ThemeToggle } from "@/components/theme-toggle";
import { LoginForm } from "./login-form";

export const metadata = { title: "Connexion" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getActor()) redirect("/");
  const { next } = await searchParams;
  return (
    <main className="relative flex flex-1 items-center justify-center px-4 py-16">
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-accent text-lg font-bold text-accent-fg shadow-sm">
            TL
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">TourLink</h1>
          <p className="mt-1 text-sm text-muted">Rooming lists, APIS et excursions de tous vos partenaires, au même endroit.</p>
        </div>
        <div className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
          <LoginForm next={next ?? "/"} />
        </div>
      </div>
    </main>
  );
}
