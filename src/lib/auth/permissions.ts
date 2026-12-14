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

/** Créer / modifier / supprimer des dossiers, gérer les excursions et les agences d'un dossier. */
export function canManageTrips(a: Actor) {
  return a.isMaster;
}

/** Gérer les utilisateurs d'une agence. */
export function canManageUsersOf(a: Actor, agencyId: string) {
  return a.isSuperadmin || (a.role === "admin" && a.agencyId === agencyId);
}

/** Les agences master voient tous les voyageurs ; les autres uniquement les leurs. */
export function visibleAgencyFilter(a: Actor): string | null {
  return a.isMaster ? null : a.agencyId;
}

/** Peut agir (import, saisie, suppression) au nom de cette agence. */
export function canActForAgency(a: Actor, agencyId: string) {
  return a.isMaster || a.agencyId === agencyId;
}

/** Charge un dossier en vérifiant que l'utilisateur y a accès. */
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
