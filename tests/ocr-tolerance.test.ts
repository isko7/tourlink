import { describe, expect, it } from "vitest";
import { fixFrenchPassport, headerField, pdfTable, readTable } from "@/lib/parsing/tabular";
import { findPeopleInText } from "@/lib/parsing/people";
import type { PdfLine } from "@/lib/parsing/types";

/** Ligne positionnée : [x, texte, largeur] (largeur ≈ 5 pt par caractère). */
const line = (y: number, ...items: [number, string][]): PdfLine => ({
  page: 1,
  y,
  items: items.map(([x, text]) => ({ x, y, w: text.length * 5, text, whole: true })),
});

describe("tolérance aux erreurs d'OCR", () => {
  it("reconnaît des en-têtes mal orthographiés", () => {
    expect(headerField("EXPIRATON")).toBe("docExpiryDate");
    expect(headerField("NATIONAUTÉ")).toBe("nationality");
    expect(headerField("PIÈCE D'nentré")).toBe("docNumber");
    expect(headerField("DTPASS")).toBe("docIssueDate");
    expect(headerField("NANTES")).toBeNull();
  });

  it("corrige les confusions dans un numéro de passeport français", () => {
    expect(fixFrenchPassport("Z1EA89635")).toBe("21EA89635");
    expect(fixFrenchPassport("12AB3456O")).toBe("12AB34560");
    expect(fixFrenchPassport("C01234567")).toBe("C01234567"); // autre format : inchangé
  });

  it("lit une civilité précédée d'un bord de tableau", () => {
    expect(findPeopleInText("[Mme DUPONT ANNE")[0]).toMatchObject({ civility: "Mme", lastName: "DUPONT" });
  });

  it("déduit les colonnes sans en-tête d'après leur contenu", () => {
    const lines = [
      line(-100, [75, "Civ"], [107, "NOM"], [164, "PRENOM"], [225, "DT NAISS"], [272, "NATIONALITE"], [484, "DTPASS"]),
      line(-112, [75, "Mr"], [107, "MARTIN"], [164, "PAUL"], [225, "15/08/1946"], [272, "Française"], [364, "25EE78760"], [484, "08/07/2025"], [533, "07/07/2035"]),
      line(-127, [75, "Mrs"], [107, "ROSE"], [164, "ANNE"], [225, "27/11/1946"], [272, "Française"], [364, "Z1AH67816"], [484, "27/04/2021"], [533, "26/04/2031"]),
      line(-140, [600, "TOTAL Pax = 2"]),
    ];
    const table = pdfTable(lines)!;
    const r = readTable(table, [])!;
    expect(r.people.map((p) => [p.lastName, p.birthDate, p.nationality, p.docNumber, p.docIssueDate, p.docExpiryDate])).toEqual([
      ["MARTIN", "1946-08-15", "FR", "25EE78760", "2025-07-08", "2035-07-07"],
      ["ROSE", "1946-11-27", "FR", "21AH67816", "2021-04-27", "2031-04-26"],
    ]);
  });
});
