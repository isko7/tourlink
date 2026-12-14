import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { and, eq, gt, lt } from "drizzle-orm";
import { db } from "@/db";
import { agencies, sessions, users } from "@/db/schema";

export const SESSION_COOKIE = "tl_session";
const SESSION_DAYS = 30;

export interface Actor {
  id: string;
  email: string;
  name: string;
  role: "superadmin" | "admin" | "user";
  agencyId: string | null;
  agencyName: string | null;
  agencyShortName: string | null;
  agencyColor: string | null;
  /** Super-admin ou utilisateur d'une agence master. */
  isMaster: boolean;
  isSuperadmin: boolean;
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await db.insert(sessions).values({ id: hashToken(token), userId, expiresAt });
  // Nettoyage opportuniste des sessions expirées de cet utilisateur
  await db.delete(sessions).where(and(eq(sessions.userId, userId), lt(sessions.expiresAt, new Date())));
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.id, hashToken(token)));
  jar.delete(SESSION_COOKIE);
}

/** Utilisateur connecté (mis en cache pour la durée de la requête), ou null. */
export const getActor = cache(async (): Promise<Actor | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
      active: users.active,
      agencyId: users.agencyId,
      agencyName: agencies.name,
      agencyShortName: agencies.shortName,
      agencyColor: agencies.color,
      agencyActive: agencies.active,
      agencyMaster: agencies.isMaster,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .leftJoin(agencies, eq(agencies.id, users.agencyId))
    .where(and(eq(sessions.id, hashToken(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  const u = rows[0];
  if (!u || !u.active) return null;
  if (u.role !== "superadmin" && (!u.agencyId || u.agencyActive === false)) return null;
  const isSuperadmin = u.role === "superadmin";
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    agencyId: u.agencyId,
    agencyName: u.agencyName,
    agencyShortName: u.agencyShortName,
    agencyColor: u.agencyColor,
    isSuperadmin,
    isMaster: isSuperadmin || Boolean(u.agencyMaster),
  };
});

/** Exige une session valide (redirige vers la connexion sinon). */
export async function requireActor(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect("/login");
  return actor;
}
