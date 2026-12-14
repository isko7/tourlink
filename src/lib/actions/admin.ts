"use server";

import { and, eq, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { agencies, sessions, travelers, trips, users } from "@/db/schema";
import { canManageUsersOf } from "@/lib/auth/permissions";
import { hashPassword, passwordProblem } from "@/lib/auth/password";
import { requireActor } from "@/lib/auth/session";
import { normCity } from "@/lib/parsing/normalize";

export type AdminResult = { error?: string; ok?: string } | undefined;

const AgencySchema = z.object({
  name: z.string().trim().min(1, "Le nom est obligatoire").max(120),
  shortName: z.string().trim().min(1, "Le libellé court est obligatoire").max(30),
  isMaster: z.boolean(),
  color: z.string().regex(/^#?[0-9a-fA-F]{6}$/, "Couleur invalide"),
  defaultDeparture: z.string().trim().max(60).nullable(),
  active: z.boolean(),
});

export async function saveAgency(agencyId: string | null, _: AdminResult, form: FormData): Promise<AdminResult> {
  const actor = await requireActor();
  if (!actor.isSuperadmin) return { error: "Réservé au super-administrateur." };
  const parsed = AgencySchema.safeParse({
    name: form.get("name"),
    shortName: form.get("shortName"),
    isMaster: form.get("isMaster") === "on",
    color: form.get("color"),
    defaultDeparture: String(form.get("defaultDeparture") ?? "").trim() || null,
    active: agencyId ? form.get("active") === "on" : true,
  });
  if (!parsed.success) return { error: parsed.error.issues.map((i) => i.message).join(" · ") };
  const v = {
    ...parsed.data,
    shortName: parsed.data.shortName.toUpperCase(),
    color: parsed.data.color.replace("#", "").toUpperCase(),
    defaultDeparture: normCity(parsed.data.defaultDeparture),
  };
  if (agencyId) await db.update(agencies).set(v).where(eq(agencies.id, agencyId));
  else await db.insert(agencies).values(v);
  revalidatePath("/admin/agencies");
  return { ok: "Agence enregistrée." };
}

const OwnAgencySchema = AgencySchema.pick({ name: true, shortName: true, color: true, defaultDeparture: true });

/**
 * An agency admin edits their own agency. Only descriptive fields are read: the trip-creation
 * right (master) and the active flag are never taken from the form, whatever the browser sends.
 */
export async function updateOwnAgency(_: AdminResult, form: FormData): Promise<AdminResult> {
  const actor = await requireActor();
  if (actor.role !== "admin" || !actor.agencyId) return { error: "Réservé aux administrateurs d'agence." };
  const parsed = OwnAgencySchema.safeParse({
    name: form.get("name"),
    shortName: form.get("shortName"),
    color: form.get("color"),
    defaultDeparture: String(form.get("defaultDeparture") ?? "").trim() || null,
  });
  if (!parsed.success) return { error: parsed.error.issues.map((i) => i.message).join(" · ") };
  await db
    .update(agencies)
    .set({
      name: parsed.data.name,
      shortName: parsed.data.shortName.toUpperCase(),
      color: parsed.data.color.replace("#", "").toUpperCase(),
      defaultDeparture: normCity(parsed.data.defaultDeparture),
    })
    .where(eq(agencies.id, actor.agencyId));
  revalidatePath("/agency");
  return { ok: "Agence enregistrée." };
}

/** Super admin only. Refused while the agency still has travelers or created trips (deactivate it instead). */
export async function deleteAgency(agencyId: string): Promise<AdminResult> {
  const actor = await requireActor();
  if (!actor.isSuperadmin) return { error: "Réservé au super-administrateur." };
  const [{ travelersCount, tripsCount }] = await db
    .select({
      travelersCount: sql<number>`(select count(*)::int from ${travelers} t where t.agency_id = ${agencyId})`,
      tripsCount: sql<number>`(select count(*)::int from ${trips} t where t.created_by_agency_id = ${agencyId})`,
    })
    .from(agencies)
    .where(eq(agencies.id, agencyId));
  if (travelersCount > 0 || tripsCount > 0) {
    return {
      error: `Impossible de supprimer cette agence : elle a ${travelersCount} voyageur(s) et ${tripsCount} dossier(s) créé(s). Désactivez-la plutôt.`,
    };
  }
  await db.delete(agencies).where(eq(agencies.id, agencyId));
  revalidatePath("/admin/agencies");
  return { ok: "Agence supprimée." };
}

const UserSchema = z.object({
  name: z.string().trim().min(1, "Le nom est obligatoire").max(120),
  email: z.string().trim().toLowerCase().email("E-mail invalide"),
  role: z.enum(["admin", "user"]),
  agencyId: z.string().uuid("Choisissez une agence"),
});

export async function createUser(_: AdminResult, form: FormData): Promise<AdminResult> {
  const actor = await requireActor();
  const parsed = UserSchema.safeParse({
    name: form.get("name"),
    email: form.get("email"),
    role: form.get("role"),
    agencyId: actor.isSuperadmin ? form.get("agencyId") : actor.agencyId,
  });
  if (!parsed.success) return { error: parsed.error.issues.map((i) => i.message).join(" · ") };
  if (!canManageUsersOf(actor, parsed.data.agencyId)) return { error: "Accès refusé." };
  const password = String(form.get("password") ?? "");
  const problem = passwordProblem(password);
  if (problem) return { error: problem };
  const exists = await db.query.users.findFirst({ where: eq(sql`lower(${users.email})`, parsed.data.email) });
  if (exists) return { error: "Un compte existe déjà avec cet e-mail." };
  await db.insert(users).values({ ...parsed.data, passwordHash: await hashPassword(password) });
  revalidatePath("/admin/users");
  return { ok: `Compte créé pour ${parsed.data.email}.` };
}

async function loadManagedUser(userId: string) {
  const actor = await requireActor();
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user || user.role === "superadmin" || !user.agencyId || !canManageUsersOf(actor, user.agencyId)) return { actor, user: null };
  return { actor, user };
}

export async function updateUser(userId: string, data: { role: "admin" | "user"; active: boolean; name: string }): Promise<AdminResult> {
  const { actor, user } = await loadManagedUser(userId);
  if (!user) return { error: "Accès refusé." };
  if (user.id === actor.id && (!data.active || data.role !== "admin")) return { error: "Vous ne pouvez pas retirer vos propres droits." };
  if (!data.name.trim()) return { error: "Le nom est obligatoire." };
  if (data.role !== "admin" || !data.active) {
    // Keep at least one active admin per agency.
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(users)
      .where(and(eq(users.agencyId, user.agencyId!), eq(users.role, "admin"), eq(users.active, true), ne(users.id, user.id)));
    if (user.role === "admin" && user.active && n === 0 && !actor.isSuperadmin) {
      return { error: "L'agence doit conserver au moins un administrateur actif." };
    }
  }
  await db.update(users).set({ role: data.role, active: data.active, name: data.name.trim() }).where(eq(users.id, userId));
  if (!data.active) await db.delete(sessions).where(eq(sessions.userId, userId));
  revalidatePath("/admin/users");
  return { ok: "Utilisateur mis à jour." };
}

export async function resetUserPassword(userId: string, password: string): Promise<AdminResult> {
  const { user } = await loadManagedUser(userId);
  if (!user) return { error: "Accès refusé." };
  const problem = passwordProblem(password);
  if (problem) return { error: problem };
  await db.update(users).set({ passwordHash: await hashPassword(password) }).where(eq(users.id, userId));
  await db.delete(sessions).where(eq(sessions.userId, userId));
  return { ok: "Mot de passe réinitialisé : l'utilisateur doit se reconnecter." };
}

export async function deleteUser(userId: string): Promise<AdminResult> {
  const { actor, user } = await loadManagedUser(userId);
  if (!user) return { error: "Accès refusé." };
  if (user.id === actor.id) return { error: "Vous ne pouvez pas supprimer votre propre compte." };
  await db.delete(users).where(eq(users.id, userId));
  revalidatePath("/admin/users");
  return { ok: "Utilisateur supprimé." };
}
