import "server-only";
import { and, asc, desc, eq, gte, ilike, lt, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { agencies, excursionRegistrations, excursions, imports, rooms, tripAgencies, travelers, trips, users } from "@/db/schema";
import { visibleAgencyFilter } from "@/lib/auth/permissions";
import { maskTraveler } from "@/lib/privacy";
import type { Actor } from "@/lib/auth/session";

export const PAGE_SIZE = 30;

export interface TripListItem {
  id: string;
  name: string;
  reference: string | null;
  startDate: string;
  endDate: string;
  maxPax: number | null;
  status: "draft" | "open" | "closed" | "archived";
  pax: number;
  tl: number;
  mine: number;
  agencies: { name: string; color: string }[];
  /** Name of the agency that created the trip. */
  createdBy: string | null;
  /** The user manages this trip (super admin, or their agency created it). */
  manages: boolean;
}

export async function listTrips(
  actor: Actor,
  opts: { q?: string; scope?: "upcoming" | "past" | "all"; page?: number },
): Promise<{ items: TripListItem[]; total: number }> {
  const today = new Date().toISOString().slice(0, 10);
  const where: SQL[] = [];
  // Everyone but the super admin sees the trips their agency created or takes part in.
  if (!actor.isSuperadmin) {
    where.push(
      sql`(${trips.createdByAgencyId} = ${actor.agencyId} or exists (select 1 from ${tripAgencies} ta where ta.trip_id = ${sql.raw(`"trips"."id"`)} and ta.agency_id = ${actor.agencyId}))`,
    );
  }
  if (opts.q?.trim()) {
    const q = `%${opts.q.trim()}%`;
    where.push(or(ilike(trips.name, q), ilike(trips.reference, q))!);
  }
  if (opts.scope === "past") where.push(lt(trips.endDate, today));
  else if (opts.scope !== "all") where.push(gte(trips.endDate, today));

  const page = Math.max(1, opts.page ?? 1);
  const cond = where.length ? and(...where) : undefined;
  const me = actor.agencyId ?? "00000000-0000-0000-0000-000000000000";
  // Explicit outer-table reference (Drizzle drops the table prefix in single-table selects).
  const tripId = sql.raw(`"trips"."id"`);

  const [rows, [{ count }]] = await Promise.all([
    db
      .select({
        id: trips.id,
        name: trips.name,
        reference: trips.reference,
        startDate: trips.startDate,
        endDate: trips.endDate,
        maxPax: trips.maxPax,
        status: trips.status,
        pax: sql<number>`(select count(*)::int from ${travelers} t where t.trip_id = ${tripId} and not t.is_tour_leader)`,
        tl: sql<number>`(select count(*)::int from ${travelers} t where t.trip_id = ${tripId} and t.is_tour_leader)`,
        mine: sql<number>`(select count(*)::int from ${travelers} t where t.trip_id = ${tripId} and t.agency_id = ${me} and not t.is_tour_leader)`,
        agencies: sql<{ name: string; color: string }[]>`coalesce((
          select json_agg(json_build_object('name', a.short_name, 'color', coalesce(ta.color_override, a.color)) order by (a.id = ${sql.raw(`"trips"."created_by_agency_id"`)}) desc nulls last, ta.created_at)
          from ${tripAgencies} ta join ${agencies} a on a.id = ta.agency_id where ta.trip_id = ${tripId}
        ), '[]'::json)`,
        createdBy: sql<string | null>`(select a.name from ${agencies} a where a.id = ${sql.raw(`"trips"."created_by_agency_id"`)})`,
        createdByAgencyId: trips.createdByAgencyId,
      })
      .from(trips)
      .where(cond)
      .orderBy(opts.scope === "past" ? desc(trips.startDate) : asc(trips.startDate), asc(trips.name))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.select({ count: sql<number>`count(*)::int` }).from(trips).where(cond),
  ]);
  return {
    items: rows.map(({ createdByAgencyId, ...r }) => ({
      ...r,
      manages: actor.isSuperadmin || (actor.isMaster && createdByAgencyId === actor.agencyId),
    })),
    total: count,
  };
}

/**
 * Everything needed to display a trip. Every agency sees all travelers, rooms and excursion
 * sign-ups; agencies that do not manage the trip get other agencies' identity details masked.
 */
export async function loadTripView(actor: Actor, trip: { id: string; createdByAgencyId: string | null }) {
  const tripId = trip.id;
  // null when the user manages the trip, otherwise their own agency
  const own = visibleAgencyFilter(actor, trip);

  const [linkRows, travelerRows, roomRows, excursionRows, totals, importRows] = await Promise.all([
    db
      .select({
        id: agencies.id,
        name: agencies.name,
        shortName: agencies.shortName,
        color: agencies.color,
        colorOverride: tripAgencies.colorOverride,
        quota: tripAgencies.quota,
        defaultDeparture: agencies.defaultDeparture,
      })
      .from(tripAgencies)
      .innerJoin(agencies, eq(agencies.id, tripAgencies.agencyId))
      .where(eq(tripAgencies.tripId, tripId))
      .orderBy(asc(tripAgencies.createdAt)),
    db.select().from(travelers).where(eq(travelers.tripId, tripId)).orderBy(asc(travelers.position), asc(travelers.createdAt)),
    db.select().from(rooms).where(eq(rooms.tripId, tripId)).orderBy(asc(rooms.position)),
    db.select().from(excursions).where(eq(excursions.tripId, tripId)).orderBy(asc(excursions.position), asc(excursions.date), asc(excursions.createdAt)),
    db
      .select({
        agencyId: travelers.agencyId,
        pax: sql<number>`count(*) filter (where not ${travelers.isTourLeader})::int`,
        tl: sql<number>`count(*) filter (where ${travelers.isTourLeader})::int`,
      })
      .from(travelers)
      .where(eq(travelers.tripId, tripId))
      .groupBy(travelers.agencyId),
    db
      .select({
        id: imports.id,
        kind: imports.kind,
        fileName: imports.fileName,
        method: imports.method,
        stats: imports.stats,
        warnings: imports.warnings,
        createdAt: imports.createdAt,
        agencyName: agencies.shortName,
        userName: users.name,
        excursionName: excursions.name,
      })
      .from(imports)
      .innerJoin(agencies, eq(agencies.id, imports.agencyId))
      .leftJoin(users, eq(users.id, imports.userId))
      .leftJoin(excursions, eq(excursions.id, imports.excursionId))
      .where(own ? and(eq(imports.tripId, tripId), eq(imports.agencyId, own)) : eq(imports.tripId, tripId))
      .orderBy(desc(imports.createdAt))
      .limit(100),
  ]);

  const regs = excursionRows.length
    ? await db
        .select({ excursionId: excursionRegistrations.excursionId, travelerId: excursionRegistrations.travelerId })
        .from(excursionRegistrations)
        .innerJoin(travelers, eq(travelers.id, excursionRegistrations.travelerId))
        .where(eq(travelers.tripId, tripId))
    : [];
  const registeredCount = excursionRows.length
    ? await db
        .select({ excursionId: excursionRegistrations.excursionId, n: sql<number>`count(*)::int` })
        .from(excursionRegistrations)
        .innerJoin(travelers, eq(travelers.id, excursionRegistrations.travelerId))
        .where(and(eq(travelers.tripId, tripId), sql`not ${travelers.isTourLeader}`))
        .groupBy(excursionRegistrations.excursionId)
    : [];

  return {
    // The trip's creator first, then the other agencies in the order they joined.
    agencies: linkRows
      .map((a) => ({ ...a, color: (a.colorOverride || a.color).replace("#", ""), isCreator: a.id === trip.createdByAgencyId }))
      .sort((a, b) => Number(b.isCreator) - Number(a.isCreator)),
    travelers: travelerRows.map((t) => (own && t.agencyId !== own ? maskTraveler(t) : { ...t, masked: false })),
    rooms: roomRows,
    excursions: excursionRows.map((e) => ({
      ...e,
      travelerIds: regs.filter((r) => r.excursionId === e.id).map((r) => r.travelerId),
      totalRegistered: registeredCount.find((r) => r.excursionId === e.id)?.n ?? 0,
    })),
    totals: {
      pax: totals.reduce((n, t) => n + t.pax, 0),
      tl: totals.reduce((n, t) => n + t.tl, 0),
      byAgency: Object.fromEntries(totals.map((t) => [t.agencyId, t])),
    },
    imports: importRows,
  };
}

export type TripView = Awaited<ReturnType<typeof loadTripView>>;
