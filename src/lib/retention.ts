/**
 * GDPR retention: travelers' identity details (birth date and place, nationality, maiden name,
 * identity document, notes) are wiped once a trip ended more than DATA_RETENTION_MONTHS ago
 * (3 by default). Names, rooms and excursion sign-ups are kept for the trip history.
 * Runs daily (Vercel cron → /api/cron/purge) and can be run by hand (`npm run db:purge`).
 */
import { and, inArray, isNotNull, isNull, lt, or } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { loginAttempts, travelers, trips } from "../db/schema";

export function retentionMonths(): number {
  const n = Number(process.env.DATA_RETENTION_MONTHS ?? 3);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 3;
}

/** Date after which a trip's identity details are wiped (YYYY-MM-DD). */
export function purgeDateFor(endDate: string, months = retentionMonths()): string {
  const d = new Date(`${endDate}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = PostgresJsDatabase<any>;

export async function purgeExpiredData(db: AnyDb, now = new Date()) {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - retentionMonths());
  const cutoffDay = cutoff.toISOString().slice(0, 10);

  const expired = await db.select({ id: trips.id }).from(trips).where(lt(trips.endDate, cutoffDay));
  const tripIds = expired.map((t) => t.id);
  let wiped = 0;
  if (tripIds.length) {
    const res = await db
      .update(travelers)
      .set({
        maidenName: null,
        birthDate: null,
        birthPlace: null,
        nationality: null,
        docType: null,
        docNumber: null,
        docIssueDate: null,
        docExpiryDate: null,
        docIssuePlace: null,
        notes: null,
        updatedAt: now,
      })
      .where(
        and(
          inArray(travelers.tripId, tripIds),
          // Only rows that still hold something: the job is idempotent and cheap to rerun.
          or(
            isNotNull(travelers.maidenName),
            isNotNull(travelers.birthDate),
            isNotNull(travelers.birthPlace),
            isNotNull(travelers.nationality),
            isNotNull(travelers.docType),
            isNotNull(travelers.docNumber),
            isNotNull(travelers.docIssueDate),
            isNotNull(travelers.docExpiryDate),
            isNotNull(travelers.docIssuePlace),
            isNotNull(travelers.notes),
          ),
        ),
      )
      .returning({ tripId: travelers.tripId });
    wiped = res.length;
    // Stamp trips purged for the first time, and trips where data was wiped again just now.
    const touched = [...new Set(res.map((r) => r.tripId))];
    await db
      .update(trips)
      .set({ identityPurgedAt: now })
      .where(
        and(
          inArray(trips.id, tripIds),
          touched.length ? or(isNull(trips.identityPurgedAt), inArray(trips.id, touched)) : isNull(trips.identityPurgedAt),
        ),
      );
  }

  // Sign-in throttling only needs the last few minutes.
  const dayAgo = new Date(now.getTime() - 86_400_000);
  const attempts = await db.delete(loginAttempts).where(lt(loginAttempts.createdAt, dayAgo)).returning({ id: loginAttempts.id });

  return { expiredTrips: tripIds.length, travelersWiped: wiped, loginAttemptsDeleted: attempts.length, cutoff: cutoffDay };
}
