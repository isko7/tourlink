"use server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { agencies, excursionRegistrations, excursions, rooms, tripAgencies, travelers, trips } from "@/db/schema";
import { canActForAgency, canCreateTrips, ForbiddenError, loadTripFor, managesTrip, NotFoundError } from "@/lib/auth/permissions";
import { requireActor, type Actor } from "@/lib/auth/session";
import { civilityFromGender, genderFromCivility, matchKey, normCity, normNationality, upperName } from "@/lib/parsing/normalize";

export type ActionResult = { error?: string; ok?: string; id?: string } | undefined;

async function guard<T>(fn: (actor: Actor) => Promise<T>): Promise<T | { error: string }> {
  const actor = await requireActor();
  try {
    return await fn(actor);
  } catch (e) {
    if (e instanceof ForbiddenError || e instanceof NotFoundError) return { error: e.message };
    if (e instanceof z.ZodError) return { error: e.issues.map((i) => i.message).join(" · ") };
    throw e;
  }
}

const opt = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  return s === "" ? null : s;
};
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide");

/* ------------------------------------------------------------------ */
/* Trips                                                                */
/* ------------------------------------------------------------------ */

const TripSchema = z
  .object({
    name: z.string().trim().min(1, "Le nom du voyage est obligatoire").max(120),
    reference: z.string().trim().max(60).nullable(),
    startDate: isoDate,
    endDate: isoDate,
    maxPax: z.coerce.number().int().min(1).max(10000).nullable(),
    status: z.enum(["draft", "open", "closed", "archived"]),
    notes: z.string().max(4000).nullable(),
  })
  .refine((t) => t.endDate >= t.startDate, { message: "La date de retour précède la date de départ" });

function tripFromForm(form: FormData) {
  return TripSchema.parse({
    name: String(form.get("name") ?? ""),
    reference: opt(form.get("reference")),
    startDate: String(form.get("startDate") ?? ""),
    endDate: String(form.get("endDate") ?? ""),
    maxPax: opt(form.get("maxPax")),
    status: String(form.get("status") ?? "open"),
    notes: opt(form.get("notes")),
  });
}

export async function createTrip(_: ActionResult, form: FormData): Promise<ActionResult> {
  const res = await guard(async (actor) => {
    if (!canCreateTrips(actor)) throw new ForbiddenError("Seules les agences master créent des dossiers.");
    const t = tripFromForm(form);
    const agencyIds = new Set(form.getAll("agencyIds").map(String));
    // The creating agency owns the trip; the super admin, who has no agency, picks a master agency.
    let ownerId = actor.agencyId;
    if (actor.isSuperadmin) {
      const chosen = String(form.get("ownerAgencyId") ?? "");
      const owner = chosen ? await db.query.agencies.findFirst({ where: eq(agencies.id, chosen) }) : null;
      if (!owner?.isMaster) return { error: "Choisissez l'agence créatrice du dossier." };
      ownerId = owner.id;
    }
    if (ownerId) agencyIds.add(ownerId);
    const id = await db.transaction(async (tx) => {
      const [trip] = await tx
        .insert(trips)
        .values({
          name: t.name,
          reference: t.reference,
          startDate: t.startDate,
          endDate: t.endDate,
          maxPax: t.maxPax,
          status: t.status,
          notes: t.notes,
          createdByAgencyId: ownerId,
          createdByUserId: actor.id,
        })
        .returning({ id: trips.id });
      const valid = agencyIds.size
        ? await tx.select({ id: agencies.id }).from(agencies).where(inArray(agencies.id, [...agencyIds]))
        : [];
      if (valid.length) await tx.insert(tripAgencies).values(valid.map((a) => ({ tripId: trip.id, agencyId: a.id })));
      return trip.id;
    });
    return { id };
  });
  if ("error" in res) return res;
  redirect(`/trips/${res.id}`);
}

export async function updateTrip(tripId: string, _: ActionResult, form: FormData): Promise<ActionResult> {
  return guard(async (actor) => {
    const trip = await loadTripFor(actor, tripId);
    if (!managesTrip(actor, trip)) throw new ForbiddenError();
    const t = tripFromForm(form);
    await db
      .update(trips)
      .set({
        name: t.name,
        reference: t.reference,
        startDate: t.startDate,
        endDate: t.endDate,
        maxPax: t.maxPax,
        status: t.status,
        notes: t.notes,
        updatedAt: new Date(),
      })
      .where(eq(trips.id, tripId));
    revalidatePath(`/trips/${tripId}`);
    return { ok: "Dossier enregistré." };
  });
}

export async function deleteTrip(tripId: string): Promise<ActionResult> {
  const res = await guard(async (actor) => {
    const trip = await loadTripFor(actor, tripId);
    if (!managesTrip(actor, trip)) throw new ForbiddenError();
    await db.delete(trips).where(eq(trips.id, tripId));
    return {};
  });
  if (res && "error" in res) return res;
  redirect("/");
}

export async function linkAgency(tripId: string, agencyId: string): Promise<ActionResult> {
  return guard(async (actor) => {
    const trip = await loadTripFor(actor, tripId);
    if (!managesTrip(actor, trip)) throw new ForbiddenError();
    await db.insert(tripAgencies).values({ tripId, agencyId }).onConflictDoNothing();
    revalidatePath(`/trips/${tripId}`);
    return { ok: "Agence ajoutée." };
  });
}

export async function unlinkAgency(tripId: string, agencyId: string): Promise<ActionResult> {
  return guard(async (actor) => {
    const trip = await loadTripFor(actor, tripId);
    if (!managesTrip(actor, trip)) throw new ForbiddenError();
    if (agencyId === trip.createdByAgencyId) return { error: "L'agence qui a créé le dossier ne peut pas en être retirée." };
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(travelers)
      .where(and(eq(travelers.tripId, tripId), eq(travelers.agencyId, agencyId)));
    if (n > 0) return { error: `Cette agence a encore ${n} voyageur(s) dans le dossier : supprimez-les d'abord.` };
    await db.delete(tripAgencies).where(and(eq(tripAgencies.tripId, tripId), eq(tripAgencies.agencyId, agencyId)));
    revalidatePath(`/trips/${tripId}`);
    return { ok: "Agence retirée du dossier." };
  });
}

export async function updateTripAgency(
  tripId: string,
  agencyId: string,
  data: { quota: number | null; colorOverride: string | null },
): Promise<ActionResult> {
  return guard(async (actor) => {
    const trip = await loadTripFor(actor, tripId);
    if (!managesTrip(actor, trip)) throw new ForbiddenError();
    const color = data.colorOverride?.replace("#", "").toUpperCase() ?? null;
    if (color && !/^[0-9A-F]{6}$/.test(color)) return { error: "Couleur invalide." };
    await db
      .update(tripAgencies)
      .set({ quota: data.quota, colorOverride: color })
      .where(and(eq(tripAgencies.tripId, tripId), eq(tripAgencies.agencyId, agencyId)));
    revalidatePath(`/trips/${tripId}`);
    return { ok: "Enregistré." };
  });
}

/* ------------------------------------------------------------------ */
/* Travelers                                                            */
/* ------------------------------------------------------------------ */

const TravelerSchema = z.object({
  /** Only used for the super admin: everyone else enters data for their own agency. */
  agencyId: z.string().uuid("Agence invalide").nullable(),
  civility: z.enum(["Mr", "Mme", "Mlle", "Enf"]).nullable(),
  lastName: z.string().trim().max(80),
  firstName: z.string().trim().max(80),
  maidenName: z.string().trim().max(80).nullable(),
  gender: z.enum(["H", "F"]).nullable(),
  birthDate: isoDate.nullable(),
  birthPlace: z.string().trim().max(80).nullable(),
  nationality: z.string().trim().max(40).nullable(),
  docType: z.enum(["P", "I"]).nullable(),
  docNumber: z.string().trim().max(40).nullable(),
  docIssueDate: isoDate.nullable(),
  docExpiryDate: isoDate.nullable(),
  docIssuePlace: z.string().trim().max(80).nullable(),
  departureCity: z.string().trim().max(60).nullable(),
  saleStatus: z.enum(["confirmed", "request", "option"]),
  isTourLeader: z.boolean(),
  notes: z.string().max(2000).nullable(),
});
export type TravelerInput = z.infer<typeof TravelerSchema>;

export async function saveTraveler(tripId: string, travelerId: string | null, input: TravelerInput): Promise<ActionResult> {
  return guard(async (actor) => {
    const trip = await loadTripFor(actor, tripId);
    const t = TravelerSchema.parse(input);
    if (!t.lastName && !t.firstName && !t.isTourLeader) return { error: "Le nom est obligatoire." };
    const cur = travelerId
      ? await db.query.travelers.findFirst({ where: and(eq(travelers.id, travelerId), eq(travelers.tripId, tripId)) })
      : null;
    if (travelerId && (!cur || !canActForAgency(actor, trip, cur.agencyId))) throw new NotFoundError("Voyageur introuvable");
    // A manually entered record belongs to the creator's agency;
    // an existing record keeps its agency (only the super admin can change it).
    const agencyId = actor.isSuperadmin ? t.agencyId ?? cur?.agencyId : cur ? cur.agencyId : actor.agencyId;
    if (!agencyId) return { error: "Choisissez l'agence." };
    await requireLinkedAgency(tripId, agencyId);
    const values = {
      ...t,
      agencyId,
      lastName: upperName(t.lastName),
      firstName: upperName(t.firstName),
      maidenName: t.maidenName ? upperName(t.maidenName) : null,
      birthPlace: t.birthPlace ? upperName(t.birthPlace) : null,
      docIssuePlace: t.docIssuePlace ? upperName(t.docIssuePlace) : null,
      docNumber: t.docNumber ? t.docNumber.replace(/\s+/g, "").toUpperCase() : null,
      nationality: normNationality(t.nationality),
      departureCity: normCity(t.departureCity),
      gender: t.gender ?? genderFromCivility(t.civility),
      civility: t.civility ?? civilityFromGender(t.gender),
      matchKey: matchKey(t.lastName, t.firstName),
      updatedAt: new Date(),
    };
    if (cur) {
      // Agency change (super admin): the room, which belonged to the previous agency, is released.
      const roomId = cur.agencyId === agencyId ? cur.roomId : null;
      await db.update(travelers).set({ ...values, roomId }).where(eq(travelers.id, cur.id));
    } else {
      const [{ max }] = await db
        .select({ max: sql<number>`coalesce(max(${travelers.position}), 0)::int` })
        .from(travelers)
        .where(eq(travelers.tripId, tripId));
      await db.insert(travelers).values({ ...values, tripId, position: max + 1 });
    }
    revalidatePath(`/trips/${tripId}`);
    return { ok: "Voyageur enregistré." };
  });
}

export async function deleteTravelers(tripId: string, ids: string[]): Promise<ActionResult> {
  return guard(async (actor) => {
    const trip = await loadTripFor(actor, tripId);
    if (!ids.length) return {};
    const rows = await db
      .select({ id: travelers.id, agencyId: travelers.agencyId })
      .from(travelers)
      .where(and(eq(travelers.tripId, tripId), inArray(travelers.id, ids)));
    const allowed = rows.filter((r) => canActForAgency(actor, trip, r.agencyId)).map((r) => r.id);
    if (allowed.length) await db.delete(travelers).where(inArray(travelers.id, allowed));
    await removeEmptyRooms(tripId);
    revalidatePath(`/trips/${tripId}`);
    return { ok: `${allowed.length} voyageur(s) supprimé(s).` };
  });
}

async function requireLinkedAgency(tripId: string, agencyId: string) {
  const link = await db.query.tripAgencies.findFirst({
    where: and(eq(tripAgencies.tripId, tripId), eq(tripAgencies.agencyId, agencyId)),
  });
  if (!link) throw new ForbiddenError("Votre agence n'est pas rattachée à ce dossier : ajoutez-la dans l'onglet Agences.");
}

async function removeEmptyRooms(tripId: string) {
  await db.execute(
    sql`delete from ${rooms} r where r.trip_id = ${tripId} and not exists (select 1 from ${travelers} t where t.room_id = r.id)`,
  );
}

/* ------------------------------------------------------------------ */
/* Rooms                                                                */
/* ------------------------------------------------------------------ */

const RoomSchema = z.object({
  /** Only used for the super admin. */
  agencyId: z.string().uuid().nullable(),
  type: z.enum(["single", "double", "twin", "triple", "quad", "other"]),
  travelerIds: z.array(z.string().uuid()).min(1, "Choisissez au moins un occupant").max(8),
});

/** Creates or updates a room and its occupants. */
export async function saveRoom(tripId: string, roomId: string | null, input: z.infer<typeof RoomSchema>): Promise<ActionResult> {
  return guard(async (actor) => {
    const trip = await loadTripFor(actor, tripId);
    const r = RoomSchema.parse(input);
    const cur = roomId ? await db.query.rooms.findFirst({ where: and(eq(rooms.id, roomId), eq(rooms.tripId, tripId)) }) : null;
    if (roomId && (!cur || !canActForAgency(actor, trip, cur.agencyId))) throw new NotFoundError("Chambre introuvable");
    // New room: the user's agency. Existing room: its original agency.
    const agencyId = cur ? cur.agencyId : actor.isSuperadmin ? r.agencyId : actor.agencyId;
    if (!agencyId) return { error: "Choisissez l'agence." };
    await requireLinkedAgency(tripId, agencyId);
    const occupants = await db
      .select({ id: travelers.id, agencyId: travelers.agencyId })
      .from(travelers)
      .where(and(eq(travelers.tripId, tripId), inArray(travelers.id, r.travelerIds)));
    if (occupants.length !== r.travelerIds.length || occupants.some((o) => o.agencyId !== agencyId)) {
      throw new ForbiddenError("Les occupants d'une chambre doivent appartenir à l'agence de la chambre.");
    }
    await db.transaction(async (tx) => {
      let id = roomId;
      if (id) {
        await tx.update(rooms).set({ type: r.type }).where(eq(rooms.id, id));
        await tx.update(travelers).set({ roomId: null }).where(eq(travelers.roomId, id));
      } else {
        const [{ max }] = await tx
          .select({ max: sql<number>`coalesce(max(${rooms.position}), 0)::int` })
          .from(rooms)
          .where(and(eq(rooms.tripId, tripId), eq(rooms.agencyId, agencyId)));
        [{ id }] = await tx.insert(rooms).values({ tripId, agencyId, type: r.type, position: max + 1 }).returning({ id: rooms.id });
      }
      await tx.update(travelers).set({ roomId: id, updatedAt: new Date() }).where(inArray(travelers.id, r.travelerIds));
    });
    await removeEmptyRooms(tripId);
    revalidatePath(`/trips/${tripId}`);
    return { ok: "Chambre enregistrée." };
  });
}

export async function deleteRoom(tripId: string, roomId: string): Promise<ActionResult> {
  return guard(async (actor) => {
    const trip = await loadTripFor(actor, tripId);
    const cur = await db.query.rooms.findFirst({ where: and(eq(rooms.id, roomId), eq(rooms.tripId, tripId)) });
    if (!cur || !canActForAgency(actor, trip, cur.agencyId)) throw new NotFoundError("Chambre introuvable");
    await db.delete(rooms).where(eq(rooms.id, roomId));
    revalidatePath(`/trips/${tripId}`);
    return { ok: "Chambre supprimée (les voyageurs restent dans le dossier, sans chambre)." };
  });
}

/* ------------------------------------------------------------------ */
/* Excursions                                                           */
/* ------------------------------------------------------------------ */

const ExcursionSchema = z.object({
  name: z.string().trim().min(1, "Le nom de l'excursion est obligatoire").max(120),
  date: isoDate.nullable(),
  description: z.string().max(2000).nullable(),
  price: z.string().max(40).nullable(),
  capacity: z.coerce.number().int().min(1).max(10000).nullable(),
  includeTourLeader: z.boolean(),
});

export async function saveExcursion(tripId: string, excursionId: string | null, input: z.infer<typeof ExcursionSchema>): Promise<ActionResult> {
  return guard(async (actor) => {
    const trip = await loadTripFor(actor, tripId);
    if (!managesTrip(actor, trip)) throw new ForbiddenError("Seules les agences master gèrent les excursions.");
    const e = ExcursionSchema.parse(input);
    if (excursionId) {
      await db.update(excursions).set({ ...e, updatedAt: new Date() }).where(and(eq(excursions.id, excursionId), eq(excursions.tripId, tripId)));
    } else {
      const [{ max }] = await db
        .select({ max: sql<number>`coalesce(max(${excursions.position}), 0)::int` })
        .from(excursions)
        .where(eq(excursions.tripId, tripId));
      await db.insert(excursions).values({ ...e, tripId, position: max + 1 });
    }
    revalidatePath(`/trips/${tripId}`);
    return { ok: "Excursion enregistrée." };
  });
}

export async function deleteExcursion(tripId: string, excursionId: string): Promise<ActionResult> {
  return guard(async (actor) => {
    const trip = await loadTripFor(actor, tripId);
    if (!managesTrip(actor, trip)) throw new ForbiddenError();
    await db.delete(excursions).where(and(eq(excursions.id, excursionId), eq(excursions.tripId, tripId)));
    revalidatePath(`/trips/${tripId}`);
    return { ok: "Excursion supprimée." };
  });
}

/**
 * Replaces excursion sign-ups for the travelers the user manages
 * (other agencies' sign-ups are left untouched).
 */
export async function setRegistrations(tripId: string, excursionId: string, travelerIds: string[]): Promise<ActionResult> {
  return guard(async (actor) => {
    const trip = await loadTripFor(actor, tripId);
    const exc = await db.query.excursions.findFirst({ where: and(eq(excursions.id, excursionId), eq(excursions.tripId, tripId)) });
    if (!exc) throw new NotFoundError("Excursion introuvable");
    const scopeCond = managesTrip(actor, trip)
      ? eq(travelers.tripId, tripId)
      : and(eq(travelers.tripId, tripId), eq(travelers.agencyId, actor.agencyId!));
    const scope = await db.select({ id: travelers.id }).from(travelers).where(scopeCond);
    const scopeIds = new Set(scope.map((s) => s.id));
    const wanted = travelerIds.filter((id) => scopeIds.has(id));
    await db.transaction(async (tx) => {
      if (scopeIds.size) {
        await tx
          .delete(excursionRegistrations)
          .where(and(eq(excursionRegistrations.excursionId, excursionId), inArray(excursionRegistrations.travelerId, [...scopeIds])));
      }
      if (wanted.length) {
        await tx.insert(excursionRegistrations).values(wanted.map((travelerId) => ({ excursionId, travelerId }))).onConflictDoNothing();
      }
      await tx.update(excursions).set({ updatedAt: new Date() }).where(eq(excursions.id, excursionId));
    });
    revalidatePath(`/trips/${tripId}`);
    return { ok: "Inscriptions enregistrées." };
  });
}
