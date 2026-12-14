"use server";

import { eq, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { users } from "@/db/schema";
import { hashPassword, passwordProblem, verifyPassword } from "@/lib/auth/password";
import { createSession, destroySession, requireActor } from "@/lib/auth/session";
import { blockedForMinutes, clearFailures, clientIp, recordFailure } from "@/lib/auth/throttle";

export type FormState = { error?: string; ok?: string } | undefined;

// Dummy hash: response time is the same whether or not the email exists.
const DUMMY_HASH = "$2b$12$rJFAg.zwT8y.I4kz0IesbuDcTlpuxSdqNBaqMYcU.z3xuMsRX3plq";

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const next = String(form.get("next") ?? "/");
  if (!email || !password) return { error: "Renseignez votre e-mail et votre mot de passe." };
  const ip = await clientIp();
  const wait = await blockedForMinutes(email, ip);
  if (wait > 0) {
    return { error: `Trop de tentatives de connexion. Réessayez dans ${wait} minute${wait > 1 ? "s" : ""}.` };
  }
  const user = await db.query.users.findFirst({ where: eq(sql`lower(${users.email})`, email), with: { agency: true } });
  const valid = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !valid) {
    await recordFailure(email, ip);
    return { error: "E-mail ou mot de passe incorrect." };
  }
  await clearFailures(email);
  if (!user.active || (user.agency && !user.agency.active)) return { error: "Ce compte est désactivé." };
  await createSession(user.id);
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}

export async function changePassword(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  const current = String(form.get("current") ?? "");
  const next = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  const user = await db.query.users.findFirst({ where: eq(users.id, actor.id) });
  if (!user || !(await verifyPassword(current, user.passwordHash))) return { error: "Mot de passe actuel incorrect." };
  const problem = passwordProblem(next);
  if (problem) return { error: problem };
  if (next !== confirm) return { error: "Les deux mots de passe ne correspondent pas." };
  await db.update(users).set({ passwordHash: await hashPassword(next) }).where(eq(users.id, actor.id));
  return { ok: "Mot de passe modifié." };
}
