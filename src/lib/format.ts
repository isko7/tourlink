import { frDate } from "@/lib/parsing/normalize";

export { frDate };

export function dateRange(start: string, end: string) {
  return `${frDate(start)} → ${frDate(end)}`;
}

export function nights(start: string, end: string) {
  return Math.round((Date.parse(end) - Date.parse(start)) / 86400000);
}

export const STATUS_LABEL = { draft: "Brouillon", open: "Ouvert", closed: "Clôturé", archived: "Archivé" } as const;
export const STATUS_TONE = { draft: "neutral", open: "success", closed: "warning", archived: "neutral" } as const;
export const SALE_LABEL = { confirmed: "Confirmé", request: "Request", option: "Option" } as const;
export const ROOM_LABEL = { single: "Single", double: "Double", twin: "Twin", triple: "Triple", quad: "Quadruple", other: "Autre" } as const;
export const KIND_LABEL = { rooming: "Rooming list", apis: "APIS", excursion: "Excursion" } as const;
