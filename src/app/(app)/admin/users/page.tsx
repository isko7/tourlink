import { redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { agencies, users } from "@/db/schema";
import { requireActor } from "@/lib/auth/session";
import { UsersAdmin } from "@/components/admin/users-admin";

export const metadata = { title: "Utilisateurs" };

export default async function UsersPage() {
  const actor = await requireActor();
  if (!actor.isSuperadmin && actor.role !== "admin") redirect("/");
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      active: users.active,
      lastLoginAt: users.lastLoginAt,
      agencyId: users.agencyId,
      agencyName: agencies.name,
    })
    .from(users)
    .leftJoin(agencies, eq(agencies.id, users.agencyId))
    .where(actor.isSuperadmin ? undefined : eq(users.agencyId, actor.agencyId!))
    .orderBy(asc(agencies.name), asc(users.name));
  const agencyList = actor.isSuperadmin
    ? await db.select({ id: agencies.id, name: agencies.name }).from(agencies).orderBy(asc(agencies.name))
    : [{ id: actor.agencyId!, name: actor.agencyName ?? "" }];
  return <UsersAdmin users={rows} agencies={agencyList} meId={actor.id} isSuperadmin={actor.isSuperadmin} />;
}
