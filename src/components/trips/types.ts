import type { Excursion, Room, Traveler, Trip } from "@/db/schema";

export interface WorkspaceAgency {
  id: string;
  name: string;
  shortName: string;
  color: string;
  quota: number | null;
  colorOverride: string | null;
  isMaster: boolean;
  defaultDeparture: string | null;
}

export interface WorkspaceData {
  trip: Pick<Trip, "id" | "name" | "reference" | "startDate" | "endDate" | "maxPax" | "status" | "showDeparture" | "notes">;
  me: { isMaster: boolean; agencyId: string | null; isSuperadmin: boolean };
  agencies: WorkspaceAgency[];
  /** Agences actives non rattachées (proposées à l'ajout, master uniquement). */
  otherAgencies: { id: string; name: string }[];
  travelers: Traveler[];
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
}

export type Tab = "rooming" | "travelers" | "excursions" | "agencies" | "history" | "settings";

export function travelerName(t: Pick<Traveler, "civility" | "lastName" | "firstName" | "isTourLeader">) {
  const n = [t.civility, t.lastName, t.firstName].filter(Boolean).join(" ");
  if (t.isTourLeader) return t.lastName || t.firstName ? `${n} (TL)` : "Tour leader";
  return n || "(sans nom)";
}
