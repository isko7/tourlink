import { describe, expect, it } from "vitest";
import { parseApis, parseExcursion, parseRooming } from "@/lib/parsing/heuristics";
import { findPeopleInText } from "@/lib/parsing/people";
import type { DocRow, ExtractedDoc } from "@/lib/parsing/types";

const doc = (format: ExtractedDoc["format"], rows: string[][], tables: string[][][] = []): ExtractedDoc => ({
  format,
  rows: rows.map((cells): DocRow => ({ cells, source: "para" })),
  tables,
  needsOcr: false,
  text: rows.map((r) => r.join(" | ")).join("\n"),
});

describe("reading people", () => {
  it("splits on the usual separators (comma, et, avec, +, |)", () => {
    const names = (s: string) => findPeopleInText(s).map((p) => `${p.civility} ${p.lastName}/${p.firstName}`);
    expect(names("Mr DUPONT JEAN, Mme DUPONT MARIE")).toEqual(["Mr DUPONT/JEAN", "Mme DUPONT/MARIE"]);
    expect(names("Mme LEROY Anne avec Mme PETIT Lucie")).toEqual(["Mme LEROY/ANNE", "Mme PETIT/LUCIE"]);
    expect(names("Mr BLANC Paul et Mme NOIR Sophie")).toEqual(["Mr BLANC/PAUL", "Mme NOIR/SOPHIE"]);
    expect(names("Mme ROUX LEA (12/03/1955) | Mr ROUX PAUL")).toEqual(["Mme ROUX/LEA", "Mr ROUX/PAUL"]);
  });

  it("detects the tour leader and the departure city", () => {
    const [a, b] = findPeopleInText("Mme ROSE Alice + Mr VERT Marc (Tour Leader) | Départ NANTES");
    expect(a.isTourLeader).toBe(false);
    expect(b.isTourLeader).toBe(true);
    expect(b.lastName).toBe("VERT");
  });
});

describe("rooming list", () => {
  it("reads Single / Double / Twin sections and an unnamed TL", () => {
    const r = parseRooming(
      doc("docx", [
        ["Single(s)"],
        ["001", "Mme DURAND ALICE", "Départ PARIS"],
        ["002", "TL"],
        ["TOTAL Single(s) = 2"],
        ["Double(s)"],
        ["001", "Mr MARTIN PAUL, Mme MARTIN JULIE", "Départ NANTES"],
        ["Twin(s)"],
        ["001", "Mme ROSE ANNE avec Mme LYS EMMA"],
        ["Soit un total de 4 chambres pour 5 personnes + 1 TL"],
      ]),
    );
    expect(r.people.map((p) => [p.lastName || "TL", p.roomType, p.roomRef])).toEqual([
      ["DURAND", "single", "r1"],
      ["TL", "single", "r2"],
      ["MARTIN", "double", "r3"],
      ["MARTIN", "double", "r3"],
      ["ROSE", "twin", "r4"],
      ["LYS", "twin", "r4"],
    ]);
    expect(r.people[0].departureCity).toBe("PARIS");
    expect(r.people[2].departureCity).toBe("NANTES");
    expect(r.warnings).toEqual([]);
  });

  it("attaches birth dates written on the next line (PDF)", () => {
    const r = parseRooming(doc("pdf", [["CHAMBRE DOUBLE GRAND LIT"], ["...", "Mme ROUX LEA (12/03/1955) | Mr ROUX PAUL", "1"], ["(21/06/1957)"], ["1 chambres au total pour", "2 pax"]]));
    expect(r.people.map((p) => p.birthDate)).toEqual(["1955-03-12", "1957-06-21"]);
    expect(r.people.every((p) => p.roomType === "double")).toBe(true);
  });

  it("flags a mismatch with the stated total", () => {
    const r = parseRooming(doc("pdf", [["Double"], ["Mr A AA", "Mme B BB"], ["3 personne(s) au total"]]));
    expect(r.warnings.some((w) => w.includes("annonce 3"))).toBe(true);
  });

  it("groups an Excel rooming list by room number", () => {
    const table = [
      ["N° chambre", "Type", "Nom", "Prénom"],
      ["1", "Double", "MARTIN", "Paul"],
      ["", "", "MARTIN", "Julie"],
      ["2", "Single", "DURAND", "Alice"],
    ];
    const r = parseRooming(doc("xlsx", table, [table]));
    expect(r.people.map((p) => [p.lastName, p.roomRef, p.roomType])).toEqual([
      ["MARTIN", "t1", "double"],
      ["MARTIN", "t1", "double"],
      ["DURAND", "t2", "single"],
    ]);
  });
});

describe("APIS", () => {
  it("recognizes headers and prefers the title when the gender conflicts", () => {
    const table = [
      ["Civ", "NOM", "PRENOM", "DT NAISS", "NATIONALITE", "SEXE", "N° PASSEPORT", "N° CNI", "DT PASS", "DT EXP", "NOM JF"],
      ["Mrs", "DURAND", "ALICE", "05/05/1960", "Française", "M", "", "AB123456", "10/10/2021", "09/10/2031", "PETIT"],
    ];
    const r = parseApis(doc("docx", [], [table]));
    const p = r.people[0];
    expect(p).toMatchObject({ civility: "Mme", gender: "F", nationality: "FR", docType: "I", docNumber: "AB123456", maidenName: "PETIT", docExpiryDate: "2031-10-09" });
    expect(r.warnings).toHaveLength(1);
  });

  it("reads a combined \"P number\" document column", () => {
    const table = [
      ["NOM", "PIÈCE D'IDENTITÉ", "DÉLIVRÉ LE", "EXPIRATION", "DATE DE NAISSANCE", "NATIONALITÉ"],
      ["Mme DURAND ALICE *", "P 12AB34567", "02/02/2020", "01/02/2030", "18/08/1970", "FRANCAISE"],
    ];
    const r = parseApis(doc("pdf", [], [table]));
    expect(r.people[0]).toMatchObject({ lastName: "DURAND", firstName: "ALICE", docType: "P", docNumber: "12AB34567", birthDate: "1970-08-18" });
  });
});

describe("excursion", () => {
  it("reads sign-ups and the excursion name, without the total row", () => {
    const table = [
      ["Dos", "Civ", "Nom", "Prénom", "Ville", "Nb"],
      ["008", "Mme", "ROSE", "ANNE", "Vannes", "1"],
      ["", "", "Total 123", "VOYAGE", "", "1"],
    ];
    const r = parseExcursion(doc("docx", [["LISTE NOMINATIVE Prestation EXC - RANDONNEE DU VOLCAN"]], [table]));
    expect(r.meta.excursionName).toBe("RANDONNEE DU VOLCAN");
    expect(r.people.map((p) => p.lastName)).toEqual(["ROSE"]);
    expect(r.people[0].departureCity).toBeNull();
  });
});
