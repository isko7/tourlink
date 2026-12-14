import type { Excursion, Room, Traveler, Trip } from "@/db/schema";

export interface WorkspaceAgency {
  id: string;
  name: string;
  shortName: string;
  color: string;
  quota: number | null;
  colorOverride: string | null;
  /** This agency created the trip. */
  isCreator: boolean;
  defaultDeparture: string | null;
}

export interface WorkspaceData {
  trip: Pick<Trip, "id" | "name" | "reference" | "startDate" | "endDate" | "maxPax" | "status" | "notes">;
  /** `manages`: super admin, or the user's agency created this trip. */
  me: { manages: boolean; agencyId: string | null; isSuperadmin: boolean };
  /** Name of the agency that created the trip. */
  createdBy: string | null;
  agencies: WorkspaceAgency[];
  /** Active agencies not yet linked (offered for adding, masters only). */
  otherAgencies: { id: string; name: string }[];
  /** `masked`: another agency's traveler whose identity details are hidden (shown as MASK). */
  travelers: (Traveler & { masked: boolean })[];
  rooms: Room[];
  excursions: (Excursion & { travelerIds: string[]; totalRegistered: number })[];
  totals: { pax: number; tl: number; byAgency: Record<string, { pax: number; tl: number }> };
  imports: {
    id: string;
    kind: "rooming" | "apis" | "excursion";
    fileName: string;
    method: string;
    stats: Record<string, number>;
    warnings: string[];
    createdAt: Date;
    agencyName: string;
    userName: string | null;
    excursionName: string | null;
  }[];
  aiAvailable: boolean;
  /** GDPR retention: date identity details are (or were) wiped, and when it happened. */
  retention: { purgeDate: string; months: number; purgedAt: Date | null };
}

export type Tab = "rooming" | "travelers" | "excursions" | "agencies" | "history" | "settings";

export function travelerName(t: Pick<Traveler, "civility" | "lastName" | "firstName" | "isTourLeader">) {
  const n = [t.civility, t.lastName, t.firstName].filter(Boolean).join(" ");
  if (t.isTourLeader) return t.lastName || t.firstName ? `${n} (TL)` : "Tour leader";
  return n || "(sans nom)";
}
