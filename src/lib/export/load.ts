import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { agencies, excursionRegistrations, excursions, rooms, tripAgencies, travelers, trips } from "@/db/schema";
import type { ExportAgency, ExportExcursion, ExportRoom, ExportTraveler, ExportTrip } from "./model";

export interface ExportData {
  trip: ExportTrip & { id: string };
  agencies: ExportAgency[];
  rooms: ExportRoom[];
  travelers: ExportTraveler[];
  excursions: ExportExcursion[];
}

/**
 * Loads a trip for export. `agencyId` restricts the data to one agency
 * (non-master users only export their own clients).
 */
export async function loadExportData(tripId: string, agencyId: string | null): Promise<ExportData> {
  const trip = await db.query.trips.findFirst({ where: eq(trips.id, tripId) });
  if (!trip) throw new Error("Dossier introuvable");

  const links = await db
    .select({
      id: agencies.id,
      name: agencies.name,
      shortName: agencies.shortName,
      color: agencies.color,
      colorOverride: tripAgencies.colorOverride,
      isMaster: agencies.isMaster,
      linkedAt: tripAgencies.createdAt,
    })
    .from(tripAgencies)
    .innerJoin(agencies, eq(agencies.id, tripAgencies.agencyId))
    .where(eq(tripAgencies.tripId, tripId));

  const tFilter = agencyId ? and(eq(travelers.tripId, tripId), eq(travelers.agencyId, agencyId)) : eq(travelers.tripId, tripId);
  const rFilter = agencyId ? and(eq(rooms.tripId, tripId), eq(rooms.agencyId, agencyId)) : eq(rooms.tripId, tripId);
  const [travelerRows, roomRows, excursionRows] = await Promise.all([
    db.select().from(travelers).where(tFilter).orderBy(asc(travelers.position), asc(travelers.createdAt)),
    db.select().from(rooms).where(rFilter).orderBy(asc(rooms.position)),
    db.select().from(excursions).where(eq(excursions.tripId, tripId)).orderBy(asc(excursions.position), asc(excursions.date), asc(excursions.createdAt)),
  ]);

  // Agencies present in the data but not (or no longer) linked to the trip
  const missing = [...new Set(travelerRows.map((t) => t.agencyId))].filter((id) => !links.some((l) => l.id === id));
  const extra = missing.length ? await db.select().from(agencies).where(inArray(agencies.id, missing)) : [];

  // Agency order: the trip's creator first, then the order they were linked to the trip.
  const all = [
    ...links.map((l) => ({ ...l, color: l.colorOverride || l.color })),
    ...extra.map((a) => ({ ...a, colorOverride: null, linkedAt: a.createdAt })),
  ].sort(
    (a, b) =>
      Number(b.id === trip.createdByAgencyId) - Number(a.id === trip.createdByAgencyId) ||
      a.linkedAt.getTime() - b.linkedAt.getTime(),
  );
  const exportAgencies: ExportAgency[] = all.map((a, i) => ({
    id: a.id,
    name: a.name,
    shortName: a.shortName,
    color: a.color.replace("#", "").toUpperCase(),
    isMaster: a.isMaster,
    order: i,
  }));

  const regs = excursionRows.length
    ? await db
        .select({ excursionId: excursionRegistrations.excursionId, travelerId: excursionRegistrations.travelerId })
        .from(excursionRegistrations)
        .where(inArray(excursionRegistrations.excursionId, excursionRows.map((e) => e.id)))
    : [];
  const visible = new Set(travelerRows.map((t) => t.id));

  return {
    trip: {
      id: trip.id,
      name: trip.name,
      reference: trip.reference,
      startDate: trip.startDate,
      endDate: trip.endDate,
    },
    agencies: exportAgencies,
    rooms: roomRows.map((r) => ({ id: r.id, agencyId: r.agencyId, type: r.type, position: r.position })),
    travelers: travelerRows,
    excursions: excursionRows.map((e) => ({
      id: e.id,
      name: e.name,
      date: e.date,
      includeTourLeader: e.includeTourLeader,
      travelerIds: regs.filter((r) => r.excursionId === e.id && visible.has(r.travelerId)).map((r) => r.travelerId),
      updatedAt: e.updatedAt,
    })),
  };
}
