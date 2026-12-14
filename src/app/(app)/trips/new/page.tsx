import Link from "next/link";
import { redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import { db } from "@/db";
import { agencies } from "@/db/schema";
import { createTrip } from "@/lib/actions/trips";
import { requireActor } from "@/lib/auth/session";
import { Card } from "@/components/ui/card";
import { TripForm } from "@/components/trips/trip-form";

export const metadata = { title: "Nouveau dossier" };

export default async function NewTripPage() {
  const actor = await requireActor();
  if (!actor.isMaster) redirect("/");
  const list = await db.select().from(agencies).where(eq(agencies.active, true)).orderBy(asc(agencies.name));
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/" className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg">
        <ArrowLeft className="size-4" /> Dossiers
      </Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Nouveau dossier de voyage</h1>
        <p className="mt-1 text-sm text-muted">Les agences participantes pourront ensuite y charger leurs rooming lists, APIS et inscriptions aux excursions.</p>
      </div>
      <Card className="p-6">
        <TripForm
          action={createTrip}
          submitLabel="Créer le dossier"
          agencies={list.map((a) => ({ id: a.id, name: a.name, mine: a.id === actor.agencyId }))}
          ownerChoices={actor.isSuperadmin ? list.filter((a) => a.isMaster).map((a) => ({ id: a.id, name: a.name })) : undefined}
        />
      </Card>
    </div>
  );
}
