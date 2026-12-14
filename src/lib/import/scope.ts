import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { excursions, tripAgencies } from "@/db/schema";
import { ForbiddenError, NotFoundError } from "@/lib/auth/permissions";
import type { Actor } from "@/lib/auth/session";
import type { ImportKindCode } from "@/lib/parsing/types";
import type { ImportScope } from "./apply";

export const ALL_AGENCIES = "all";

/**
 * Détermine les données écrasées par un import :
 * - un utilisateur non master agit toujours pour sa propre agence ;
 * - une agence master choisit l'agence (ou « toutes » pour une liste d'excursion fusionnée).
 */
export async function resolveScope(
  actor: Actor,
  trip: { id: string; createdByAgencyId: string | null },
  kind: ImportKindCode,
  requestedAgency: string | null,
  excursionId: string | null,
): Promise<{ scope: ImportScope; createAgencyId: string | null; logAgencyId: string }> {
  let agencyId: string | null;
  if (!actor.isMaster) agencyId = actor.agencyId;
  else if (requestedAgency === ALL_AGENCIES) {
    if (kind !== "excursion") throw new ForbiddenError("Choisissez l'agence concernée par ce fichier.");
    agencyId = null;
  } else agencyId = requestedAgency || actor.agencyId;

  const links = await db
    .select({ agencyId: tripAgencies.agencyId })
    .from(tripAgencies)
    .where(eq(tripAgencies.tripId, trip.id))
    .orderBy(asc(tripAgencies.createdAt));
  if (agencyId && !links.some((l) => l.agencyId === agencyId)) {
    throw new ForbiddenError("Cette agence n'est pas rattachée au dossier.");
  }
  if (!agencyId && kind !== "excursion") throw new ForbiddenError("Choisissez l'agence concernée par ce fichier.");

  if (kind === "excursion") {
    if (!excursionId) throw new ForbiddenError("Choisissez l'excursion.");
    const exc = await db.query.excursions.findFirst({ where: and(eq(excursions.id, excursionId), eq(excursions.tripId, trip.id)) });
    if (!exc) throw new NotFoundError("Excursion introuvable");
  }
  const logAgencyId = agencyId ?? actor.agencyId ?? trip.createdByAgencyId ?? links[0]?.agencyId;
  if (!logAgencyId) throw new ForbiddenError("Aucune agence rattachée au dossier.");
  return {
    scope: { tripId: trip.id, agencyId, kind, excursionId: kind === "excursion" ? excursionId : null },
    createAgencyId: agencyId,
    logAgencyId,
  };
}
