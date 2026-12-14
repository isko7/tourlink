import { notFound } from "next/navigation";
import { and, asc, eq, notInArray } from "drizzle-orm";
import { db } from "@/db";
import { agencies } from "@/db/schema";
import { loadTripFor, managesTrip, NotFoundError } from "@/lib/auth/permissions";
import { requireActor } from "@/lib/auth/session";
import { loadTripView } from "@/lib/data/trips";
import { aiAvailable } from "@/lib/parsing/ai";
import { purgeDateFor, retentionMonths } from "@/lib/retention";
import { TripWorkspace } from "@/components/trips/workspace";
import type { Tab } from "@/components/trips/types";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  try {
    const trip = await loadTripFor(actor, (await params).id);
    return { title: trip.name };
  } catch {
    return { title: "Dossier" };
  }
}

export default async function TripPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  let trip;
  try {
    trip = await loadTripFor(actor, id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  const view = await loadTripView(actor, trip);
  const manages = managesTrip(actor, trip);
  const linked = view.agencies.map((a) => a.id);
  const creator = trip.createdByAgencyId
    ? await db.query.agencies.findFirst({ where: eq(agencies.id, trip.createdByAgencyId), columns: { name: true } })
    : null;
  const others = manages
    ? await db
        .select({ id: agencies.id, name: agencies.name })
        .from(agencies)
        .where(linked.length ? and(eq(agencies.active, true), notInArray(agencies.id, linked)) : eq(agencies.active, true))
        .orderBy(asc(agencies.name))
    : [];
  const { tab } = await searchParams;

  return (
    <TripWorkspace
      initialTab={(tab as Tab) ?? "travelers"}
      data={{
        trip: {
          id: trip.id,
          name: trip.name,
          reference: trip.reference,
          startDate: trip.startDate,
          endDate: trip.endDate,
          maxPax: trip.maxPax,
          status: trip.status,
          notes: trip.notes,
        },
        me: { manages, agencyId: actor.agencyId, isSuperadmin: actor.isSuperadmin },
        createdBy: creator?.name ?? null,
        // The user's own agency first: its clients lead every list (APIS, rooming, excursions).
        agencies: [...view.agencies].sort((a, b) => Number(b.id === actor.agencyId) - Number(a.id === actor.agencyId)),
        otherAgencies: others,
        travelers: view.travelers,
        rooms: view.rooms,
        excursions: view.excursions,
        totals: view.totals,
        imports: view.imports,
        aiAvailable: aiAvailable(),
        retention: { purgeDate: purgeDateFor(trip.endDate), months: retentionMonths(), purgedAt: trip.identityPurgedAt },
      }}
    />
  );
}
