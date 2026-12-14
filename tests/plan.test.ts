import { describe, expect, it } from "vitest";
import { planImport, type ExistingTraveler } from "@/lib/import/plan";
import { emptyPerson, type ParsedPerson } from "@/lib/parsing/types";

const ex = (id: string, lastName: string, firstName: string, extra: Partial<ExistingTraveler> = {}): ExistingTraveler => ({
  id, agencyId: "a", lastName, firstName, maidenName: null, birthDate: null, isTourLeader: false, ...extra,
});
const person = (lastName: string, firstName: string, extra: Partial<ParsedPerson> = {}): ParsedPerson => ({ ...emptyPerson(), lastName, firstName, ...extra });

describe("import matching", () => {
  const existing = [ex("1", "MARTIN", "JEAN-JACQUES"), ex("2", "DURAND", "ALICE"), ex("3", "PETIT", "LUC"), ex("tl", "", "", { isTourLeader: true })];

  it("updates, creates and reports travelers missing from the file (rooming)", () => {
    const plan = planImport(existing, [person("MARTIN", "JEAN JACQUES"), person("DURAND", "ALICE"), person("NOUVEAU", "PAUL")], { kind: "rooming" });
    expect(plan.rows.map((r) => [r.action, r.travelerId])).toEqual([["update", "1"], ["update", "2"], ["create", null]]);
    // Missing travelers are reported, never deleted; a missing tour leader is left alone.
    expect(plan.absent.map((d) => d.id)).toEqual(["3"]);
  });

  it("reports the travelers missing from an APIS file", () => {
    const plan = planImport(existing, [person("DURAND", "ALICE")], { kind: "apis" });
    expect(plan.absent.map((d) => d.id)).toEqual(["1", "3"]);
  });

  it("matches an incomplete first name when there is a single candidate", () => {
    const plan = planImport(existing, [person("MARTIN", "JEAN")], { kind: "apis" });
    expect(plan.rows[0]).toMatchObject({ action: "update", travelerId: "1", matchedBy: "partial" });
  });

  it("matches an unnamed tour leader", () => {
    const plan = planImport(existing, [person("", "", { isTourLeader: true })], { kind: "rooming" });
    expect(plan.rows[0]).toMatchObject({ action: "update", travelerId: "tl" });
  });

  it("skips an unchecked row without reporting the matched traveler as missing", () => {
    const plan = planImport(existing, [person("DURAND", "ALICE"), person("PETIT", "LUC")], { kind: "rooming", excluded: new Set([1]) });
    expect(plan.rows[1].action).toBe("skip");
    expect(plan.absent.map((d) => d.id)).toEqual(["1"]);
  });

  it("uses the birth date when first names differ", () => {
    const list = [ex("9", "ROSE", "MARIE", { birthDate: "1950-01-01" })];
    const plan = planImport(list, [person("ROSE", "MARYSE", { birthDate: "1950-01-01" })], { kind: "apis" });
    expect(plan.rows[0]).toMatchObject({ action: "update", matchedBy: "birthdate" });
  });
});
