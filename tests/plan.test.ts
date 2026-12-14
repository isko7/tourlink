import { describe, expect, it } from "vitest";
import { planImport, type ExistingTraveler } from "@/lib/import/plan";
import { emptyPerson, type ParsedPerson } from "@/lib/parsing/types";

const ex = (id: string, lastName: string, firstName: string, extra: Partial<ExistingTraveler> = {}): ExistingTraveler => ({
  id, agencyId: "a", lastName, firstName, maidenName: null, birthDate: null, isTourLeader: false, ...extra,
});
const person = (lastName: string, firstName: string, extra: Partial<ParsedPerson> = {}): ParsedPerson => ({ ...emptyPerson(), lastName, firstName, ...extra });

describe("rapprochement des imports", () => {
  const existing = [ex("1", "MARTIN", "JEAN-JACQUES"), ex("2", "DURAND", "ALICE"), ex("3", "PETIT", "LUC"), ex("tl", "", "", { isTourLeader: true })];

  it("met à jour, crée et supprime les absents (rooming)", () => {
    const plan = planImport(existing, [person("MARTIN", "JEAN JACQUES"), person("DURAND", "ALICE"), person("NOUVEAU", "PAUL")], { kind: "rooming", removeMissing: true });
    expect(plan.rows.map((r) => [r.action, r.travelerId])).toEqual([["update", "1"], ["update", "2"], ["create", null]]);
    // Le tour leader n'est pas supprimé quand le fichier n'en contient pas.
    expect(plan.deletions.map((d) => d.id)).toEqual(["3"]);
  });

  it("ne supprime rien sans l'option (APIS)", () => {
    const plan = planImport(existing, [person("DURAND", "ALICE")], { kind: "apis", removeMissing: false });
    expect(plan.deletions).toEqual([]);
  });

  it("rapproche un prénom incomplet s'il n'y a qu'un candidat", () => {
    const plan = planImport(existing, [person("MARTIN", "JEAN")], { kind: "apis", removeMissing: false });
    expect(plan.rows[0]).toMatchObject({ action: "update", travelerId: "1", matchedBy: "partial" });
  });

  it("rapproche le tour leader sans nom", () => {
    const plan = planImport(existing, [person("", "", { isTourLeader: true })], { kind: "rooming", removeMissing: false });
    expect(plan.rows[0]).toMatchObject({ action: "update", travelerId: "tl" });
  });

  it("une ligne décochée est ignorée sans supprimer le voyageur reconnu", () => {
    const plan = planImport(existing, [person("DURAND", "ALICE"), person("PETIT", "LUC")], { kind: "rooming", removeMissing: true, excluded: new Set([1]) });
    expect(plan.rows[1].action).toBe("skip");
    expect(plan.deletions.map((d) => d.id)).toEqual(["1"]);
  });

  it("utilise la date de naissance quand les prénoms diffèrent", () => {
    const list = [ex("9", "ROSE", "MARIE", { birthDate: "1950-01-01" })];
    const plan = planImport(list, [person("ROSE", "MARYSE", { birthDate: "1950-01-01" })], { kind: "apis", removeMissing: false });
    expect(plan.rows[0]).toMatchObject({ action: "update", matchedBy: "birthdate" });
  });
});
