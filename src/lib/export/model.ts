/**
 * Format-independent output models: merged rooming list, APIS and excursions.
 * The Word / PDF / Excel / CSV generators only lay these models out.
 */
import { frDate } from "@/lib/parsing/normalize";

export interface ExportAgency {
  id: string;
  name: string;
  shortName: string;
  color: string; // hex without #
  isMaster: boolean;
  order: number;
}

export interface ExportTraveler {
  id: string;
  agencyId: string;
  roomId: string | null;
  position: number;
  civility: string | null;
  lastName: string;
  firstName: string;
  maidenName: string | null;
  gender: string | null;
  birthDate: string | null;
  birthPlace: string | null;
  nationality: string | null;
  docType: string | null;
  docNumber: string | null;
  docIssueDate: string | null;
  docExpiryDate: string | null;
  docIssuePlace: string | null;
  departureCity: string | null;
  saleStatus: "confirmed" | "request" | "option";
  isTourLeader: boolean;
}

export interface ExportRoom {
  id: string;
  agencyId: string;
  type: "single" | "double" | "twin" | "triple" | "quad" | "other";
  position: number;
}

export interface ExportTrip {
  name: string;
  reference: string | null;
  startDate: string;
  endDate: string;
}

export interface ExportExcursion {
  id: string;
  name: string;
  date: string | null;
  includeTourLeader: boolean;
  travelerIds: string[];
  updatedAt: Date;
}

export const ROOM_TYPE_ORDER = ["single", "double", "twin", "triple", "quad", "other"] as const;
export const ROOM_SECTION_LABEL: Record<ExportRoom["type"], string> = {
  single: "Single(s)",
  double: "Double(s)",
  twin: "Twin(s)",
  triple: "Triple(s)",
  quad: "Quadruple(s)",
  other: "Autre(s)",
};
export const ROOM_TYPE_LABEL: Record<ExportRoom["type"], string> = {
  single: "Single",
  double: "Double",
  twin: "Twin",
  triple: "Triple",
  quad: "Quadruple",
  other: "Autre",
};
const SALE_LABEL = { confirmed: "", request: "Request", option: "Option" } as const;

/** Title + LAST NAME + first name; "TL" for an unnamed tour leader; "(Tour Leader)" and "[Option]" / "[Request]" suffixes. */
export function displayName(t: ExportTraveler): string {
  const name = [t.civility, t.lastName, t.firstName].filter(Boolean).join(" ").trim();
  let s = t.isTourLeader ? (t.lastName || t.firstName ? `${name} (Tour Leader)` : "TL") : name;
  if (t.saleStatus !== "confirmed") s += ` [${SALE_LABEL[t.saleStatus]}]`;
  return s;
}

/** Darker text color for legends (same hue as the cell background). */
export function darken(hex: string, factor = 0.62): string {
  const n = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  const r = Math.round(((n >> 16) & 255) * factor);
  const g = Math.round(((n >> 8) & 255) * factor);
  const b = Math.round((n & 255) * factor);
  return [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();
}

/* ------------------------------------------------------------------ */
/* Rooming list                                                         */
/* ------------------------------------------------------------------ */

export interface RoomingLine {
  number: string;
  names: string;
  departure: string | null;
  agency: ExportAgency;
  color: string;
}

export interface RoomingModel {
  issuer: string;
  dateLabel: string;
  title: string;
  tripLine: string;
  sections: { type: ExportRoom["type"]; label: string; lines: RoomingLine[] }[];
  unassigned: RoomingLine[];
  totalRooms: number;
  pax: number;
  tl: number;
  totalLine: string;
  showDeparture: boolean;
  legend: { text: string; color: string }[];
}

function paxLabel(pax: number, tl: number) {
  return `${pax} pax${tl ? ` + ${tl} TL` : ""}`;
}

export function tripLine(trip: ExportTrip) {
  return `${trip.name.toUpperCase()} du ${frDate(trip.startDate)} au ${frDate(trip.endDate)}`;
}

export function buildRooming(
  trip: ExportTrip,
  agencies: ExportAgency[],
  rooms: ExportRoom[],
  travelers: ExportTraveler[],
  now = new Date(),
): RoomingModel {
  const agencyById = new Map(agencies.map((a) => [a.id, a]));
  // The departure column only appears when travelers leave from at least two different cities.
  const showDeparture = new Set(travelers.map((t) => t.departureCity).filter(Boolean)).size > 1;
  const byRoom = new Map<string, ExportTraveler[]>();
  for (const t of [...travelers].sort((a, b) => a.position - b.position)) {
    if (t.roomId) byRoom.set(t.roomId, [...(byRoom.get(t.roomId) ?? []), t]);
  }

  const lineFor = (agency: ExportAgency, occupants: ExportTraveler[]): Omit<RoomingLine, "number"> => {
    const deps = [...new Set(occupants.map((o) => o.departureCity).filter(Boolean))] as string[];
    return {
      names: occupants.map(displayName).join(", "),
      departure: deps.length ? deps.map((d) => `Départ ${d}`).join(" / ") : null,
      agency,
      color: agency.color,
    };
  };

  const sections: RoomingModel["sections"] = [];
  for (const type of ROOM_TYPE_ORDER) {
    const list = rooms
      .filter((r) => r.type === type && byRoom.get(r.id)?.length)
      .map((r) => ({ room: r, occupants: byRoom.get(r.id)!, agency: agencyById.get(r.agencyId)! }))
      .filter((x) => x.agency)
      .sort((a, b) => {
        if (showDeparture) {
          const da = a.occupants[0].departureCity ?? "~";
          const dbb = b.occupants[0].departureCity ?? "~";
          if (da !== dbb) return da.localeCompare(dbb, "fr");
        }
        return a.agency.order - b.agency.order || a.room.position - b.room.position;
      });
    if (!list.length) continue;
    sections.push({
      type,
      label: ROOM_SECTION_LABEL[type],
      lines: list.map((x, i) => ({ number: String(i + 1).padStart(3, "0"), ...lineFor(x.agency, x.occupants) })),
    });
  }

  const unassigned = travelers
    .filter((t) => !t.roomId || !rooms.some((r) => r.id === t.roomId))
    .sort((a, b) => (agencyById.get(a.agencyId)?.order ?? 0) - (agencyById.get(b.agencyId)?.order ?? 0) || a.position - b.position)
    .map((t, i) => ({ number: String(i + 1).padStart(3, "0"), ...lineFor(agencyById.get(t.agencyId)!, [t]) }))
    .filter((l) => l.agency);

  const placed = travelers.filter((t) => t.roomId && byRoom.has(t.roomId));
  const pax = placed.filter((t) => !t.isTourLeader).length;
  const tl = placed.filter((t) => t.isTourLeader).length;
  const totalRooms = sections.reduce((n, s) => n + s.lines.length, 0);

  // Legend: "<n> PAX <AGENCY> [DEPART <CITY>] [+ <n> TL]" per agency (and departure city)
  const legend: RoomingModel["legend"] = [];
  const groups = new Map<string, { agency: ExportAgency; dep: string | null; pax: number; tl: number }>();
  for (const t of placed) {
    const agency = agencyById.get(t.agencyId);
    if (!agency) continue;
    const dep = showDeparture ? t.departureCity ?? null : null;
    const key = `${agency.id}|${dep ?? ""}`;
    const g = groups.get(key) ?? { agency, dep, pax: 0, tl: 0 };
    if (t.isTourLeader) g.tl++;
    else g.pax++;
    groups.set(key, g);
  }
  for (const g of [...groups.values()].sort((a, b) => a.agency.order - b.agency.order || (a.dep ?? "").localeCompare(b.dep ?? ""))) {
    const dep = g.dep ? ` DEPART ${g.dep}` : "";
    const parts: string[] = [];
    if (g.pax) parts.push(`${g.pax} PAX ${g.agency.shortName.toUpperCase()}${dep}`);
    if (g.tl) parts.push(`${g.tl} TL${g.pax ? "" : ` ${g.agency.shortName.toUpperCase()}`}${dep}`);
    legend.push({ text: parts.join(" + "), color: darken(g.agency.color) });
  }

  const usedAgencies = agencies.filter((a) => travelers.some((t) => t.agencyId === a.id));
  return {
    issuer: usedAgencies.map((a) => a.name.toUpperCase()).join(" / "),
    dateLabel: `Le ${frDate(now.toISOString().slice(0, 10))}`,
    title: `REPARTITION DES CHAMBRES – ${paxLabel(pax, tl)}`,
    tripLine: tripLine(trip),
    sections,
    unassigned,
    totalRooms,
    pax,
    tl,
    totalLine: `Soit un total de ${totalRooms} chambre${totalRooms > 1 ? "s" : ""} pour ${pax} personne${pax > 1 ? "s" : ""}${tl ? ` + ${tl} TL` : ""}`,
    showDeparture,
    legend,
  };
}

/* ------------------------------------------------------------------ */
/* APIS                                                                 */
/* ------------------------------------------------------------------ */

export const APIS_HEADERS = [
  "Nom JF",
  "Nom Pax",
  "Prénom Pax",
  "Genre",
  "Date de naissance",
  "Lieu naissance",
  "Nationalité",
  "Id/Pass",
  "Numéro ID",
  "Date émission",
  "Date expiration",
] as const;

export type ApisRow = {
  maidenName: string;
  lastName: string;
  firstName: string;
  gender: string;
  birthDate: string | null;
  birthPlace: string;
  nationality: string;
  docType: string;
  docNumber: string;
  docIssueDate: string | null;
  docExpiryDate: string | null;
  agency: ExportAgency;
  complete: boolean;
};

export function buildApis(agencies: ExportAgency[], travelers: ExportTraveler[]): ApisRow[] {
  const agencyById = new Map(agencies.map((a) => [a.id, a]));
  return travelers
    .filter((t) => (t.lastName || t.firstName) && agencyById.has(t.agencyId))
    .sort((a, b) => agencyById.get(a.agencyId)!.order - agencyById.get(b.agencyId)!.order || a.position - b.position)
    .map((t) => ({
      maidenName: t.maidenName ?? "",
      lastName: t.lastName,
      firstName: t.firstName,
      gender: t.gender ?? (t.civility === "Mr" ? "H" : t.civility ? "F" : ""),
      birthDate: t.birthDate,
      birthPlace: t.birthPlace ?? "",
      nationality: t.nationality ?? "",
      docType: t.docType ?? "",
      docNumber: t.docNumber ?? "",
      docIssueDate: t.docIssueDate,
      docExpiryDate: t.docExpiryDate,
      agency: agencyById.get(t.agencyId)!,
      complete: Boolean(t.birthDate && t.docNumber && t.docExpiryDate && t.nationality),
    }));
}

/* ------------------------------------------------------------------ */
/* Excursions                                                           */
/* ------------------------------------------------------------------ */

export interface ExcursionLine {
  n: number;
  civility: string;
  lastName: string;
  firstName: string;
  gender: string;
  color: string | null;
  tourLeader: boolean;
}

export interface ExcursionModel {
  title: string;
  name: string;
  updatedLabel: string;
  lines: ExcursionLine[];
  legend: string;
  count: number;
}

export function buildExcursion(
  excursion: ExportExcursion,
  agencies: ExportAgency[],
  travelers: ExportTraveler[],
): ExcursionModel {
  const agencyById = new Map(agencies.map((a) => [a.id, a]));
  const ids = new Set(excursion.travelerIds);
  const registered = travelers
    .filter((t) => ids.has(t.id) && agencyById.has(t.agencyId))
    .sort((a, b) => agencyById.get(a.agencyId)!.order - agencyById.get(b.agencyId)!.order || a.position - b.position);
  const tls = registered.filter((t) => t.isTourLeader);
  const pax = registered.filter((t) => !t.isTourLeader);
  // The trip's tour leader is listed first when taking part, even without an explicit sign-up.
  const tripTl = travelers.find((t) => t.isTourLeader);
  if (excursion.includeTourLeader && !tls.length && tripTl) tls.push(tripTl);

  const lines: ExcursionLine[] = [];
  for (const t of [...tls, ...pax]) {
    const a = agencyById.get(t.agencyId);
    lines.push({
      n: lines.length + 1,
      civility: t.civility ?? (t.isTourLeader && !t.lastName ? "?" : ""),
      lastName: t.lastName || (t.isTourLeader ? "?" : ""),
      firstName: t.firstName || (t.isTourLeader ? "?" : ""),
      gender: t.gender ?? (t.isTourLeader ? "?" : ""),
      color: a?.color ?? null,
      tourLeader: t.isTourLeader,
    });
  }
  const counts = new Map<string, { agency: ExportAgency; n: number }>();
  for (const t of pax) {
    const a = agencyById.get(t.agencyId)!;
    counts.set(a.id, { agency: a, n: (counts.get(a.id)?.n ?? 0) + 1 });
  }
  const legend =
    [...counts.values()]
      .sort((a, b) => a.agency.order - b.agency.order)
      .map((c) => `${c.n} ${c.agency.shortName.toUpperCase()}`)
      .join(" + ") + (tls.length ? ` (+${tls.length}TL)` : "");
  return {
    title: `Excursion "${excursion.name}"`,
    name: excursion.name,
    updatedLabel: `MAJ : ${frDate(excursion.updatedAt.toISOString().slice(0, 10))}`,
    lines,
    legend: legend.trim(),
    count: pax.length,
  };
}
