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

type TripOwner = { createdByAgencyId: string | null };

/** Create trips: master agencies and the super admin. */
export function canCreateTrips(a: Actor) {
  return a.isMaster;
}

/**
 * Manage a trip (see every client, edit the trip, its agencies and excursions):
 * the super admin, or a master agency on the trips it created. On other trips,
 * a master agency is a regular participant.
 */
export function managesTrip(a: Actor, trip: TripOwner) {
  return a.isSuperadmin || (a.isMaster && a.agencyId != null && trip.createdByAgencyId === a.agencyId);
}

/** Manage an agency's users. */
export function canManageUsersOf(a: Actor, agencyId: string) {
  return a.isSuperadmin || (a.role === "admin" && a.agencyId === agencyId);
}

/** Agency whose data the user is limited to on this trip (null: every agency). */
export function visibleAgencyFilter(a: Actor, trip: TripOwner): string | null {
  return managesTrip(a, trip) ? null : a.agencyId;
}

/** Can act (entry, edit, deletion) on this agency's data within the trip. */
export function canActForAgency(a: Actor, trip: TripOwner, agencyId: string) {
  return managesTrip(a, trip) || a.agencyId === agencyId;
}

/** Loads a trip, checking the user has access to it. */
export async function loadTripFor(a: Actor, tripId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(tripId)) throw new NotFoundError("Dossier introuvable");
  const trip = await db.query.trips.findFirst({ where: eq(trips.id, tripId) });
  if (!trip) throw new NotFoundError("Dossier introuvable");
  if (a.isSuperadmin || (a.agencyId && trip.createdByAgencyId === a.agencyId)) return trip;
  if (!a.agencyId) throw new ForbiddenError();
  const link = await db.query.tripAgencies.findFirst({
    where: and(eq(tripAgencies.tripId, tripId), eq(tripAgencies.agencyId, a.agencyId)),
  });
  if (!link) throw new NotFoundError("Dossier introuvable");
  return trip;
}
