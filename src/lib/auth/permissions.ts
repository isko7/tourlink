import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { tripAgencies, trips } from "@/db/schema";
import type { Actor } from "./session";

export class ForbiddenError extends Error {
  constructor(message = "Accès refusé") {
    super(message);
  }
}

export class NotFoundError extends Error {
  constructor(message = "Introuvable") {
    super(message);
  }
}

/** Create / edit / delete trips, manage a trip's excursions and agencies. */
export function canManageTrips(a: Actor) {
  return a.isMaster;
}

/** Manage an agency's users. */
export function canManageUsersOf(a: Actor, agencyId: string) {
  return a.isSuperadmin || (a.role === "admin" && a.agencyId === agencyId);
}

/** Master agencies see every traveler; others only their own. */
export function visibleAgencyFilter(a: Actor): string | null {
  return a.isMaster ? null : a.agencyId;
}

/** Can act (import, entry, deletion) on behalf of this agency. */
export function canActForAgency(a: Actor, agencyId: string) {
  return a.isMaster || a.agencyId === agencyId;
}

/** Loads a trip, checking the user has access to it. */
export async function loadTripFor(a: Actor, tripId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(tripId)) throw new NotFoundError("Dossier introuvable");
  const trip = await db.query.trips.findFirst({ where: eq(trips.id, tripId) });
  if (!trip) throw new NotFoundError("Dossier introuvable");
  if (a.isMaster) return trip;
  if (!a.agencyId) throw new ForbiddenError();
  const link = await db.query.tripAgencies.findFirst({
    where: and(eq(tripAgencies.tripId, tripId), eq(tripAgencies.agencyId, a.agencyId)),
  });
  if (!link) throw new NotFoundError("Dossier introuvable");
  return trip;
}
