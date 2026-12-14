import "server-only";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { db } from "@/db";
import { loginAttempts } from "@/db/schema";

/** Sign-in throttling: too many failures for one email or from one IP block further attempts for a while. */
const WINDOW_MS = 15 * 60_000;
const MAX_PER_EMAIL = 5;
const MAX_PER_IP = 20;

export async function clientIp(): Promise<string> {
  const h = await headers();
  // Vercel and most proxies put the client first in x-forwarded-for.
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

function keys(email: string, ip: string) {
  return { email: `email:${email}`, ip: `ip:${ip}` };
}

/** Minutes left before a new attempt is allowed, or 0 when allowed. */
export async function blockedForMinutes(email: string, ip: string): Promise<number> {
  const k = keys(email, ip);
  const since = new Date(Date.now() - WINDOW_MS);
  const rows = await db
    .select({ key: loginAttempts.key, n: sql<number>`count(*)::int`, oldest: sql<Date>`min(${loginAttempts.createdAt})` })
    .from(loginAttempts)
    .where(and(inArray(loginAttempts.key, [k.email, k.ip]), gte(loginAttempts.createdAt, since)))
    .groupBy(loginAttempts.key);
  let waitMs = 0;
  for (const r of rows) {
    const limit = r.key === k.email ? MAX_PER_EMAIL : MAX_PER_IP;
    if (r.n >= limit) waitMs = Math.max(waitMs, new Date(r.oldest).getTime() + WINDOW_MS - Date.now());
  }
  return waitMs > 0 ? Math.ceil(waitMs / 60_000) : 0;
}

export async function recordFailure(email: string, ip: string) {
  const k = keys(email, ip);
  await db.insert(loginAttempts).values([{ key: k.email }, { key: k.ip }]);
}

export async function clearFailures(email: string) {
  await db.delete(loginAttempts).where(eq(loginAttempts.key, keys(email, "").email));
}
