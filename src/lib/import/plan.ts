import { matchKey, nameTokens } from "@/lib/parsing/normalize";
import type { ImportKindCode, ParsedPerson } from "@/lib/parsing/types";

/** Existing traveler, reduced to what matching needs. */
export interface ExistingTraveler {
  id: string;
  agencyId: string;
  lastName: string;
  firstName: string;
  maidenName: string | null;
  birthDate: string | null;
  isTourLeader: boolean;
}

export type RowAction = "create" | "update" | "skip";

export interface PlannedRow {
  index: number;
  action: RowAction;
  travelerId: string | null;
  /** How the person was recognized (shown in the preview). */
  matchedBy: "name" | "partial" | "birthdate" | "tourleader" | null;
}

export interface ImportPlan {
  rows: PlannedRow[];
  /** Agency travelers missing from the file, deleted when the option is on. */
  deletions: { id: string; name: string }[];
}

export interface PlanOptions {
  kind: ImportKindCode;
  /** Delete agency travelers missing from the file (rooming: on by default). */
  removeMissing: boolean;
  /** Rows unchecked in the preview. */
  excluded?: Set<number>;
}

function tokensOf(t: { lastName: string; firstName: string }) {
  return new Set(nameTokens(t.lastName, t.firstName));
}

function fullName(t: { lastName: string; firstName: string; isTourLeader?: boolean }) {
  const n = `${t.lastName} ${t.firstName}`.trim();
  return n || (t.isTourLeader ? "Tour leader" : "(sans nom)");
}

/**
 * Matches the people in a file against existing travelers.
 * 1. same last + first name (sorted words, no accents or hyphens)
 * 2. one name contained in the other (incomplete compound first name, added maiden name) when there is a single candidate
 * 3. same last name + same birth date
 * An existing traveler is matched at most once.
 */
export function planImport(existing: ExistingTraveler[], people: ParsedPerson[], opts: PlanOptions): ImportPlan {
  const used = new Set<string>();
  const byKey = new Map<string, ExistingTraveler[]>();
  for (const e of existing) {
    for (const k of new Set([matchKey(e.lastName, e.firstName), e.maidenName ? matchKey(e.maidenName, e.firstName) : ""])) {
      if (!k) continue;
      byKey.set(k, [...(byKey.get(k) ?? []), e]);
    }
  }
  const free = (list: ExistingTraveler[] | undefined) => (list ?? []).filter((e) => !used.has(e.id));

  const match = (p: ParsedPerson): { id: string | null; by: PlannedRow["matchedBy"] } => {
    const take = (e: ExistingTraveler, by: PlannedRow["matchedBy"]) => {
      used.add(e.id);
      return { id: e.id, by };
    };
    if (!p.lastName && !p.firstName) {
      const tl = p.isTourLeader ? existing.find((e) => e.isTourLeader && !used.has(e.id)) : undefined;
      return tl ? take(tl, "tourleader") : { id: null, by: null };
    }
    const exact = free(byKey.get(matchKey(p.lastName, p.firstName)));
    if (exact.length) return take(exact[0], "name");

    const mine = new Set(nameTokens(p.lastName, p.firstName));
    const partial = existing.filter((e) => {
      if (used.has(e.id)) return false;
      const theirs = tokensOf(e);
      const [small, big] = mine.size <= theirs.size ? [mine, theirs] : [theirs, mine];
      if (small.size < 2 && big.size > 2) return false;
      return [...small].every((t) => big.has(t)) && nameTokens(p.lastName).some((t) => theirs.has(t));
    });
    if (partial.length === 1) return take(partial[0], "partial");

    if (p.birthDate) {
      const last = nameTokens(p.lastName).join(" ");
      const bd = existing.filter(
        (e) => !used.has(e.id) && e.birthDate === p.birthDate && nameTokens(e.lastName).join(" ") === last,
      );
      if (bd.length === 1) return take(bd[0], "birthdate");
    }
    return { id: null, by: null };
  };

  const rows: PlannedRow[] = people.map((p, index) => {
    const m = match(p);
    // An unchecked row is skipped, but the matched traveler is not deleted because of it.
    const action: RowAction = opts.excluded?.has(index) ? "skip" : m.id ? "update" : "create";
    return { index, action, travelerId: m.id, matchedBy: m.by };
  });

  const fileHasTourLeader = people.some((p) => p.isTourLeader);
  const deletions = opts.removeMissing
    ? existing
        .filter((e) => !used.has(e.id))
        // The tour leader is only removed when the file contains one.
        .filter((e) => !e.isTourLeader || fileHasTourLeader)
        .map((e) => ({ id: e.id, name: fullName(e) }))
    : [];
  return { rows, deletions };
}
