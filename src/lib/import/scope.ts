import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { excursions, tripAgencies } from "@/db/schema";
import { ForbiddenError, NotFoundError } from "@/lib/auth/permissions";
import type { Actor } from "@/lib/auth/session";
import type { ImportKindCode } from "@/lib/parsing/types";
import type { ImportScope } from "./apply";

/**
 * Determines which data an import overwrites: every agency (masters included)
 * imports only on its own behalf. Only the super admin, who has no agency,
 * picks the target agency.
 */
export async function resolveScope(
  actor: Actor,
  trip: { id: string; createdByAgencyId: string | null },
  kind: ImportKindCode,
  requestedAgency: string | null,
  excursionId: string | null,
): Promise<{ scope: ImportScope; createAgencyId: string; logAgencyId: string }> {
  const agencyId = actor.isSuperadmin ? requestedAgency : actor.agencyId;
  if (!agencyId) throw new ForbiddenError("Choisissez l'agence concernée par ce fichier.");

  const links = await db
    .select({ agencyId: tripAgencies.agencyId })
    .from(tripAgencies)
    .where(eq(tripAgencies.tripId, trip.id))
    .orderBy(asc(tripAgencies.createdAt));
  if (!links.some((l) => l.agencyId === agencyId)) {
    throw new ForbiddenError("Votre agence n'est pas rattachée à ce dossier : demandez à une agence master de l'ajouter.");
  }

  if (kind === "excursion") {
    if (!excursionId) throw new ForbiddenError("Choisissez l'excursion.");
    const exc = await db.query.excursions.findFirst({ where: and(eq(excursions.id, excursionId), eq(excursions.tripId, trip.id)) });
    if (!exc) throw new NotFoundError("Excursion introuvable");
  }
  return {
    scope: { tripId: trip.id, agencyId, kind, excursionId: kind === "excursion" ? excursionId : null },
    createAgencyId: agencyId,
    logAgencyId: agencyId,
  };
}
