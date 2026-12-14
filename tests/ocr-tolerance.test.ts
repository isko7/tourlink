import { describe, expect, it } from "vitest";
import { fixFrenchPassport, headerField, pdfTable, readTable } from "@/lib/parsing/tabular";
import { findPeopleInText } from "@/lib/parsing/people";
import type { PdfLine } from "@/lib/parsing/types";

/** Positioned line: [x, text] (width ≈ 5 pt per character). */
const line = (y: number, ...items: [number, string][]): PdfLine => ({
  page: 1,
  y,
  items: items.map(([x, text]) => ({ x, y, w: text.length * 5, text, whole: true })),
});

describe("OCR error tolerance", () => {
  it("recognizes misspelled headers", () => {
    expect(headerField("EXPIRATON")).toBe("docExpiryDate");
    expect(headerField("NATIONAUTÉ")).toBe("nationality");
    expect(headerField("PIÈCE D'nentré")).toBe("docNumber");
    expect(headerField("DTPASS")).toBe("docIssueDate");
    expect(headerField("NANTES")).toBeNull();
  });

  it("fixes confusions in a French passport number", () => {
    expect(fixFrenchPassport("Z7XY12345")).toBe("27XY12345");
    expect(fixFrenchPassport("12AB3456O")).toBe("12AB34560");
    expect(fixFrenchPassport("C01234567")).toBe("C01234567"); // different format: unchanged
  });

  it("reads a title preceded by a table border", () => {
    expect(findPeopleInText("[Mme DUPONT ANNE")[0]).toMatchObject({ civility: "Mme", lastName: "DUPONT" });
  });

  it("infers header-less columns from their content", () => {
    const lines = [
      line(-100, [75, "Civ"], [107, "NOM"], [164, "PRENOM"], [225, "DT NAISS"], [272, "NATIONALITE"], [484, "DTPASS"]),
      line(-112, [75, "Mr"], [107, "MARTIN"], [164, "PAUL"], [225, "03/04/1950"], [272, "Française"], [364, "12AB34567"], [484, "01/02/2024"], [533, "31/01/2034"]),
      line(-127, [75, "Mrs"], [107, "ROSE"], [164, "ANNE"], [225, "09/09/1962"], [272, "Française"], [364, "Z4CD56789"], [484, "15/03/2022"], [533, "14/03/2032"]),
      line(-140, [600, "TOTAL Pax = 2"]),
    ];
    const table = pdfTable(lines)!;
    const r = readTable(table, [])!;
    expect(r.people.map((p) => [p.lastName, p.birthDate, p.nationality, p.docNumber, p.docIssueDate, p.docExpiryDate])).toEqual([
      ["MARTIN", "1950-04-03", "FR", "12AB34567", "2024-02-01", "2034-01-31"],
      ["ROSE", "1962-09-09", "FR", "24CD56789", "2022-03-15", "2032-03-14"],
    ]);
  });
});
