import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { agencies } from "@/db/schema";
import { requireActor } from "@/lib/auth/session";
import { Card, CardHeader } from "@/components/ui/card";
import { OwnAgencyForm } from "@/components/admin/own-agency-form";

export const metadata = { title: "Mon agence" };

export default async function OwnAgencyPage() {
  const actor = await requireActor();
  if (actor.role !== "admin" || !actor.agencyId) redirect("/");
  const agency = await db.query.agencies.findFirst({ where: eq(agencies.id, actor.agencyId) });
  if (!agency) redirect("/");
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Mon agence</h1>
      <Card>
        <CardHeader title={agency.name} description="Ces informations apparaissent dans les dossiers et les exports." />
        <div className="p-5">
          <OwnAgencyForm
            agency={{
              name: agency.name,
              shortName: agency.shortName,
              color: agency.color,
              defaultDeparture: agency.defaultDeparture,
              canCreateTrips: agency.isMaster,
            }}
          />
        </div>
      </Card>
    </div>
  );
}
