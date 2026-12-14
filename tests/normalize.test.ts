import { describe, expect, it } from "vitest";
import {
  matchKey,
  normCivility,
  normDate,
  normGender,
  normNationality,
  splitDocField,
  splitFullName,
} from "@/lib/parsing/normalize";

describe("normalization", () => {
  it("recognizes French and English titles", () => {
    expect(normCivility("Mrs")).toBe("Mme");
    expect(normCivility("M.")).toBe("Mr");
    expect(normCivility("Madame")).toBe("Mme");
    expect(normCivility("Mlle")).toBe("Mlle");
    expect(normCivility("xyz")).toBeNull();
  });

  it("splits last and first name based on case", () => {
    expect(splitFullName("DUPONT Jean-Pierre")).toEqual({ lastName: "DUPONT", firstName: "Jean-Pierre" });
    expect(splitFullName("LE GALL Annie")).toEqual({ lastName: "LE GALL", firstName: "Annie" });
    expect(splitFullName("LE GALL ANNIE")).toEqual({ lastName: "LE GALL", firstName: "ANNIE" });
    expect(splitFullName("MARTIN MARIE CLAIRE")).toEqual({ lastName: "MARTIN", firstName: "MARIE CLAIRE" });
  });

  it("matches spelling variants of the same name", () => {
    expect(matchKey("MARTIN", "Jean-Jacques")).toBe(matchKey("MARTIN", "JEAN JACQUES"));
    expect(matchKey("LÉVÊQUE", "Hélène")).toBe(matchKey("LEVEQUE", "HELENE"));
  });

  it("converts dates", () => {
    expect(normDate("16/09/1952")).toBe("1952-09-16");
    expect(normDate("1952-09-16")).toBe("1952-09-16");
    expect(normDate(new Date(Date.UTC(2033, 4, 12)))).toBe("2033-05-12");
    expect(normDate("5 août 1946")).toBe("1946-08-05");
    expect(normDate("31/02/2020")).toBeNull();
    expect(normDate("01/01/45", "birth")).toBe("1945-01-01");
  });

  it("normalizes gender, nationality and document", () => {
    expect(normGender("M")).toBe("H");
    expect(normGender("F")).toBe("F");
    expect(normNationality("Française")).toBe("FR");
    expect(normNationality("FRANCAISE")).toBe("FR");
    expect(normNationality("BEL")).toBe("BE");
    expect(splitDocField("P 12AB34567")).toEqual({ type: "P", number: "12AB34567" });
    expect(splitDocField("12AB34567")).toEqual({ type: null, number: "12AB34567" });
  });
});
