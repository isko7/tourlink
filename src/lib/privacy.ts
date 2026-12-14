/**
 * Masking of other agencies' personal data. Agencies that do not manage a trip see every
 * traveler's name, room, departure and excursions, but not their identity details.
 * Masking happens on the server: the real values never reach the browser.
 */

export const MASK = "•••";

/** Identity details hidden from other agencies. */
export const SENSITIVE_FIELDS = [
  "maidenName",
  "birthDate",
  "birthPlace",
  "nationality",
  "docType",
  "docNumber",
  "docIssueDate",
  "docExpiryDate",
  "docIssuePlace",
  "notes",
] as const;

type Sensitive = (typeof SENSITIVE_FIELDS)[number];

/** Filled fields become MASK, empty fields stay empty. */
export function maskTraveler<T extends Record<Sensitive, string | null>>(t: T): T & { masked: true } {
  const out = { ...t, masked: true as const };
  for (const f of SENSITIVE_FIELDS) {
    const v = t[f];
    (out as Record<Sensitive, string | null>)[f] = v == null || v === "" ? null : MASK;
  }
  return out;
}

export function isMasked(v: string | null | undefined) {
  return v === MASK;
}
