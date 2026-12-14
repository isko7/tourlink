import { describe, expect, it } from "vitest";
import { buildApis, buildExcursion, buildRooming, type ExportAgency, type ExportRoom, type ExportTraveler } from "@/lib/export/model";

const agencies: ExportAgency[] = [
  { id: "A", name: "Agence Alpha", shortName: "ALPHA", color: "9CC2E5", isMaster: true, order: 0 },
  { id: "B", name: "Agence Beta", shortName: "BETA", color: "A8D08D", isMaster: false, order: 1 },
];
let n = 0;
const t = (agencyId: string, roomId: string | null, civility: string, lastName: string, firstName: string, extra: Partial<ExportTraveler> = {}): ExportTraveler => ({
  id: `t${++n}`, agencyId, roomId, position: n, civility, lastName, firstName, maidenName: null, gender: null, birthDate: null, birthPlace: null,
  nationality: null, docType: null, docNumber: null, docIssueDate: null, docExpiryDate: null, docIssuePlace: null, departureCity: null,
  saleStatus: "confirmed", isTourLeader: false, ...extra,
});
const rooms: ExportRoom[] = [
  { id: "r1", agencyId: "A", type: "single", position: 0 },
  { id: "r2", agencyId: "B", type: "double", position: 0 },
  { id: "r3", agencyId: "A", type: "single", position: 1 },
];
const travelers = [
  t("A", "r1", "Mme", "DURAND", "ALICE", { departureCity: "PARIS" }),
  t("B", "r2", "Mr", "MARTIN", "PAUL", { departureCity: "NANTES" }),
  t("B", "r2", "Mme", "MARTIN", "JULIE", { departureCity: "NANTES", saleStatus: "option" }),
  t("A", "r3", "", "", "", { isTourLeader: true, departureCity: "PARIS" }),
];
const trip = { name: "Cap Test", reference: null, startDate: "2027-02-03", endDate: "2027-02-10", showDeparture: null };

describe("rooming list fusionnée", () => {
  const m = buildRooming(trip, agencies, rooms, travelers, new Date("2026-12-01"));
  it("produit titre, sections et totaux", () => {
    expect(m.title).toBe("REPARTITION DES CHAMBRES – 3 pax + 1 TL");
    expect(m.tripLine).toBe("CAP TEST du 03/02/2027 au 10/02/2027");
    expect(m.sections.map((s) => [s.label, s.lines.length])).toEqual([["Single(s)", 2], ["Double(s)", 1]]);
    expect(m.totalLine).toBe("Soit un total de 3 chambres pour 3 personnes + 1 TL");
  });
  it("affiche les départs et les statuts de vente", () => {
    expect(m.showDeparture).toBe(true);
    expect(m.sections[1].lines[0].names).toBe("Mr MARTIN PAUL, Mme MARTIN JULIE [Option]");
    expect(m.sections[1].lines[0].departure).toBe("Départ NANTES");
    expect(m.sections[0].lines.map((l) => l.names)).toContain("TL");
  });
  it("construit la légende par agence et départ", () => {
    expect(m.legend.map((l) => l.text)).toEqual(["1 PAX ALPHA DEPART PARIS + 1 TL DEPART PARIS", "2 PAX BETA DEPART NANTES"]);
  });
});

describe("APIS et excursions", () => {
  it("liste les voyageurs nommés, agence par agence", () => {
    const rows = buildApis(agencies, travelers);
    expect(rows.map((r) => r.lastName)).toEqual(["DURAND", "MARTIN", "MARTIN"]);
    expect(rows[0].gender).toBe("F");
  });
  it("met le tour leader en tête de l'excursion et compte par agence", () => {
    const m = buildExcursion(
      { id: "e", name: "Volcan", date: null, includeTourLeader: true, travelerIds: [travelers[1].id, travelers[0].id], updatedAt: new Date("2026-11-19") },
      agencies,
      travelers,
    );
    expect(m.lines.map((l) => l.lastName)).toEqual(["?", "DURAND", "MARTIN"]);
    expect(m.legend).toBe("1 ALPHA + 1 BETA (+1TL)");
    expect(m.updatedLabel).toBe("MAJ : 19/11/2026");
  });
});
