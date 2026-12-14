import { redirect } from "next/navigation";
import { asc, sql } from "drizzle-orm";
import { db } from "@/db";
import { agencies, users } from "@/db/schema";
import { requireActor } from "@/lib/auth/session";
import { AgenciesAdmin } from "@/components/admin/agencies-admin";

export const metadata = { title: "Agences" };

export default async function AgenciesPage() {
  const actor = await requireActor();
  if (!actor.isSuperadmin) redirect("/");
  const list = await db
    .select({
      id: agencies.id,
      name: agencies.name,
      shortName: agencies.shortName,
      isMaster: agencies.isMaster,
      color: agencies.color,
      defaultDeparture: agencies.defaultDeparture,
      active: agencies.active,
      users: sql<number>`(select count(*)::int from ${users} u where u.agency_id = ${sql.raw(`"agencies"."id"`)})`,
    })
    .from(agencies)
    .orderBy(asc(agencies.name));
  return <AgenciesAdmin agencies={list} />;
}
