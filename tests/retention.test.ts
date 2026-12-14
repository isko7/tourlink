import { describe, expect, it } from "vitest";
import { purgeDateFor } from "@/lib/retention";

describe("GDPR retention", () => {
  it("wipes identity details the given number of months after the return date", () => {
    expect(purgeDateFor("2027-02-10", 3)).toBe("2027-05-10");
    expect(purgeDateFor("2026-11-30", 3)).toBe("2027-03-02"); // no 30 February: rolls over
    expect(purgeDateFor("2027-01-15", 12)).toBe("2028-01-15");
  });
});
