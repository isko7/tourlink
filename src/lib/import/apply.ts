import "server-only";
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { excursionRegistrations, excursions, imports, rooms, travelers, trips } from "@/db/schema";
import { matchKey } from "@/lib/parsing/normalize";
import type { ImportKindCode, ParsedPerson } from "@/lib/parsing/types";
import { planImport, type ExistingTraveler, type ImportPlan } from "./plan";

export interface ImportScope {
  tripId: string;
  /** Agency whose data is overwritten (null: all agencies, used for global previews). */
  agencyId: string | null;
  kind: ImportKindCode;
  excursionId?: string | null;
}

export interface ImportDefaults {
  departureCity?: string | null;
  saleStatus?: "confirmed" | "request" | "option" | null;
}

export async function loadExisting(tx: Tx | typeof db, scope: ImportScope): Promise<ExistingTraveler[]> {
  return tx
    .select({
      id: travelers.id,
      agencyId: travelers.agencyId,
      lastName: travelers.lastName,
      firstName: travelers.firstName,
      maidenName: travelers.maidenName,
      birthDate: travelers.birthDate,
      isTourLeader: travelers.isTourLeader,
      roomId: travelers.roomId,
    })
    .from(travelers)
    .where(
      scope.agencyId
        ? and(eq(travelers.tripId, scope.tripId), eq(travelers.agencyId, scope.agencyId))
        : eq(travelers.tripId, scope.tripId),
    )
    .orderBy(travelers.position);
}

/** Preview: what the import will create, update, delete or unregister. */
export async function previewImport(scope: ImportScope, people: ParsedPerson[], excluded: number[] = []) {
  const existing = await loadExisting(db, scope);
  const plan = planImport(existing, people, { kind: scope.kind, excluded: new Set(excluded) });
  let unregistered = 0;
  if (scope.kind === "excursion" && scope.excursionId) {
    const regs = await registeredInScope(db, scope);
    const kept = new Set(plan.rows.filter((r) => r.action !== "skip").map((r) => r.travelerId).filter(Boolean));
    unregistered = regs.filter((id) => !kept.has(id)).length;
  }
  return { plan, unregistered, existingCount: existing.length };
}

async function registeredInScope(tx: Tx | typeof db, scope: ImportScope): Promise<string[]> {
  const rows = await tx
    .select({ id: excursionRegistrations.travelerId })
    .from(excursionRegistrations)
    .innerJoin(travelers, eq(travelers.id, excursionRegistrations.travelerId))
    .where(
      and(
        eq(excursionRegistrations.excursionId, scope.excursionId!),
        scope.agencyId ? eq(travelers.agencyId, scope.agencyId) : sql`true`,
      ),
    );
  return rows.map((r) => r.id);
}

export interface CommitInput {
  scope: ImportScope;
  people: ParsedPerson[];
  /** Indexes of rows unchecked in the preview. */
  excluded: number[];
  defaults: ImportDefaults;
  /** Agency new travelers are attached to. */
  createAgencyId: string;
  /** Agency recorded in the import history. */
  logAgencyId: string;
  userId: string;
  file: { name: string; size: number; method: string };
  warnings: string[];
}

export interface CommitStats {
  created: number;
  updated: number;
  rooms: number;
  registered: number;
  unregistered: number;
  skipped: number;
}

function nn<T>(v: T | null | undefined, fallback: T | null | undefined): T | null {
  return v ?? fallback ?? null;
}

export async function commitImport(input: CommitInput): Promise<CommitStats> {
  const { scope, people, defaults } = input;
  return db.transaction(async (tx) => {
    // Per-trip lock: two concurrent imports on the same trip run one after the other.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${scope.tripId}))`);
    const existing = await loadExisting(tx, scope);
    const plan: ImportPlan = planImport(existing, people, {
      kind: scope.kind,
      excluded: new Set(input.excluded),
    });
    const stats: CommitStats = { created: 0, updated: 0, rooms: 0, registered: 0, unregistered: 0, skipped: 0 };

    // Rooming: the agency's room allocation is fully replaced.
    const roomIds = new Map<string, string>();
    if (scope.kind === "rooming") {
      if (!scope.agencyId) throw new Error("Une rooming list doit être rattachée à une agence.");
      // The agency's rooms are replaced by the file's, except rooms that only hold tour leaders
      // missing from the file (tour leaders are usually entered by hand, not in agency lists).
      const matched = new Set(plan.rows.map((r) => r.travelerId).filter(Boolean));
      const keptTlRooms = existing
        .filter((e) => e.isTourLeader && !matched.has(e.id) && e.roomId)
        .map((e) => e.roomId!)
        .filter((roomId) => existing.filter((o) => o.roomId === roomId).every((o) => o.isTourLeader && !matched.has(o.id)));
      await tx
        .delete(rooms)
        .where(
          and(
            eq(rooms.tripId, scope.tripId),
            eq(rooms.agencyId, scope.agencyId),
            keptTlRooms.length ? notInArray(rooms.id, keptTlRooms) : sql`true`,
          ),
        );
      const refs: { ref: string; type: ParsedPerson["roomType"] }[] = [];
      for (const row of plan.rows) {
        const p = people[row.index];
        if (row.action !== "skip" && p.roomRef && !refs.some((r) => r.ref === p.roomRef)) refs.push({ ref: p.roomRef, type: p.roomType });
      }
      if (refs.length) {
        const created = await tx
          .insert(rooms)
          .values(refs.map((r, i) => ({ tripId: scope.tripId, agencyId: scope.agencyId!, type: r.type ?? "other", position: i })))
          .returning({ id: rooms.id });
        refs.forEach((r, i) => roomIds.set(r.ref, created[i].id));
        stats.rooms = refs.length;
      }
    }

    const current = new Map<string, typeof travelers.$inferSelect>();
    const ids = plan.rows.filter((r) => r.action === "update").map((r) => r.travelerId).filter((x): x is string => Boolean(x));
    if (ids.length) {
      for (const t of await tx.select().from(travelers).where(inArray(travelers.id, ids))) current.set(t.id, t);
    }

    const resultIds: (string | null)[] = [];
    const toInsert: (typeof travelers.$inferInsert)[] = [];
    const insertIndexes: number[] = [];
    const now = new Date();

    for (const row of plan.rows) {
      const p = people[row.index];
      if (row.action === "skip") {
        resultIds.push(null);
        stats.skipped++;
        continue;
      }
      const roomId = p.roomRef ? roomIds.get(p.roomRef) ?? null : null;
      const departure = p.departureCity ?? defaults.departureCity ?? null;

      if (row.action === "update" && row.travelerId) {
        const cur = current.get(row.travelerId)!;
        const set: Partial<typeof travelers.$inferInsert> = { updatedAt: now };
        const hasName = Boolean(p.lastName || p.firstName);
        if (scope.kind === "apis") {
          // APIS is the reference for identity (separate last / first name columns).
          if (hasName) Object.assign(set, { lastName: p.lastName, firstName: p.firstName });
          Object.assign(set, {
            maidenName: nn(p.maidenName, cur.maidenName),
            birthDate: nn(p.birthDate, cur.birthDate),
            birthPlace: nn(p.birthPlace, cur.birthPlace),
            nationality: nn(p.nationality, cur.nationality),
            docType: nn(p.docType, cur.docType),
            docNumber: nn(p.docNumber, cur.docNumber),
            docIssueDate: nn(p.docIssueDate, cur.docIssueDate),
            docExpiryDate: nn(p.docExpiryDate, cur.docExpiryDate),
            docIssuePlace: nn(p.docIssuePlace, cur.docIssuePlace),
          });
        } else if (hasName && !cur.lastName && !cur.firstName) {
          Object.assign(set, { lastName: p.lastName, firstName: p.firstName });
        }
        if (p.civility) set.civility = p.civility;
        if (p.gender) set.gender = p.gender;
        if (p.birthDate && !set.birthDate) set.birthDate = p.birthDate;
        if (p.isTourLeader) set.isTourLeader = true;
        if (scope.kind === "rooming") {
          set.roomId = roomId;
          set.position = row.index;
          set.departureCity = departure ?? cur.departureCity;
          if (defaults.saleStatus) set.saleStatus = defaults.saleStatus;
        } else if (p.departureCity) {
          set.departureCity = p.departureCity;
        }
        if (set.lastName !== undefined || set.firstName !== undefined) {
          set.matchKey = matchKey(set.lastName ?? cur.lastName, set.firstName ?? cur.firstName);
        }
        await tx.update(travelers).set(set).where(eq(travelers.id, row.travelerId));
        resultIds.push(row.travelerId);
        stats.updated++;
      } else {
        insertIndexes.push(row.index);
        toInsert.push({
          tripId: scope.tripId,
          agencyId: input.createAgencyId,
          roomId,
          position: scope.kind === "rooming" ? row.index : 10_000 + row.index,
          civility: p.civility,
          lastName: p.lastName,
          firstName: p.firstName,
          maidenName: p.maidenName,
          gender: p.gender,
          birthDate: p.birthDate,
          birthPlace: p.birthPlace,
          nationality: p.nationality,
          docType: p.docType,
          docNumber: p.docNumber,
          docIssueDate: p.docIssueDate,
          docExpiryDate: p.docExpiryDate,
          docIssuePlace: p.docIssuePlace,
          departureCity: departure,
          saleStatus: p.saleStatus ?? defaults.saleStatus ?? "confirmed",
          isTourLeader: p.isTourLeader,
          matchKey: matchKey(p.lastName, p.firstName),
        });
        resultIds.push(null);
      }
    }

    if (toInsert.length) {
      const inserted = await tx
        .insert(travelers)
        .values(toInsert)
        .returning({ id: travelers.id });
      insertIndexes.forEach((rowIndex, i) => {
        resultIds[rowIndex] = inserted[i].id;
      });
      stats.created = inserted.length;
    }


    if (scope.kind === "excursion") {
      if (!scope.excursionId) throw new Error("Excursion non précisée.");
      const before = new Set(await registeredInScope(tx, scope));
      const keep = [...new Set(resultIds.filter((x): x is string => Boolean(x)))];
      const toRemove = [...before].filter((id) => !keep.includes(id));
      if (toRemove.length) {
        await tx
          .delete(excursionRegistrations)
          .where(and(eq(excursionRegistrations.excursionId, scope.excursionId), inArray(excursionRegistrations.travelerId, toRemove)));
      }
      if (keep.length) {
        await tx
          .insert(excursionRegistrations)
          .values(keep.map((travelerId) => ({ excursionId: scope.excursionId!, travelerId })))
          .onConflictDoNothing();
      }
      stats.registered = keep.length;
      stats.unregistered = toRemove.length;
      await tx.update(excursions).set({ updatedAt: now }).where(eq(excursions.id, scope.excursionId));
    }

    await tx.insert(imports).values({
      tripId: scope.tripId,
      agencyId: input.logAgencyId,
      userId: input.userId,
      kind: scope.kind,
      excursionId: scope.excursionId ?? null,
      fileName: input.file.name,
      fileSize: input.file.size,
      method: input.file.method,
      stats: { ...stats },
      warnings: input.warnings.slice(0, 50),
    });
    await tx.update(trips).set({ updatedAt: now }).where(eq(trips.id, scope.tripId));
    return stats;
  });
}
