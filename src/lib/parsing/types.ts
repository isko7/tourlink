import type { Civility, Gender } from "./normalize";

export type RoomTypeCode = "single" | "double" | "twin" | "triple" | "quad" | "other";
export type ImportKindCode = "rooming" | "apis" | "excursion";

/** Une ligne de document : cellules de tableau, paragraphe ou ligne PDF découpée en blocs. */
export interface DocRow {
  cells: string[];
  source: "table" | "para" | "pdf" | "sheet";
  /** Index du tableau (docx / feuille) d'où vient la ligne. */
  table?: number;
}

export interface PdfItem {
  x: number;
  y: number;
  w: number;
  text: string;
  /** Bloc déjà complet (expression reconnue par l'OCR) : jamais fusionné avec ses voisins. */
  whole?: boolean;
}

export interface PdfLine {
  page: number;
  y: number;
  items: PdfItem[];
}

export interface ExtractedDoc {
  format: "docx" | "xlsx" | "csv" | "pdf" | "image" | "text";
  rows: DocRow[];
  /** Tableaux structurés (docx, feuilles Excel, CSV). */
  tables: string[][][];
  /** Lignes PDF avec positions, pour la lecture en colonnes. */
  pdfLines?: PdfLine[];
  /** Pas de texte exploitable : nécessite une lecture IA (scan, photo). */
  needsOcr: boolean;
  text: string;
}

/** Un voyageur tel que lu dans un document (valeurs déjà normalisées). */
export interface ParsedPerson {
  civility: Civility | null;
  lastName: string;
  firstName: string;
  maidenName: string | null;
  gender: Gender | null;
  birthDate: string | null;
  birthPlace: string | null;
  nationality: string | null;
  docType: "P" | "I" | null;
  docNumber: string | null;
  docIssueDate: string | null;
  docExpiryDate: string | null;
  docIssuePlace: string | null;
  departureCity: string | null;
  saleStatus: "confirmed" | "request" | "option" | null;
  isTourLeader: boolean;
  /** Regroupement en chambres (rooming list) : même valeur = même chambre. */
  roomRef: string | null;
  roomType: RoomTypeCode | null;
}

export interface ParseResult {
  kind: ImportKindCode;
  method: "parser" | "ocr" | "ai";
  people: ParsedPerson[];
  warnings: string[];
  meta: {
    title?: string | null;
    excursionName?: string | null;
    /** Nombre de personnes annoncé par le document (contrôle de cohérence). */
    declaredTotal?: number | null;
  };
}

export function emptyPerson(): ParsedPerson {
  return {
    civility: null,
    lastName: "",
    firstName: "",
    maidenName: null,
    gender: null,
    birthDate: null,
    birthPlace: null,
    nationality: null,
    docType: null,
    docNumber: null,
    docIssueDate: null,
    docExpiryDate: null,
    docIssuePlace: null,
    departureCity: null,
    saleStatus: null,
    isTourLeader: false,
    roomRef: null,
    roomType: null,
  };
}
