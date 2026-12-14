"use server";

import { and, eq, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { agencies, sessions, users } from "@/db/schema";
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
    // On garde au moins un administrateur actif par agence.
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
