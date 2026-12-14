import Link from "next/link";
import { buttonClass } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-24 text-center">
      <p className="text-sm font-medium text-accent">404</p>
      <h1 className="text-2xl font-semibold">Page introuvable</h1>
      <p className="text-sm text-muted">Ce dossier n'existe pas ou ne vous est pas ouvert.</p>
      <Link href="/" className={buttonClass("secondary")}>Retour aux dossiers</Link>
    </main>
  );
}
