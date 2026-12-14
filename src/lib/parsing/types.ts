import type { Civility, Gender } from "./normalize";

export type RoomTypeCode = "single" | "double" | "twin" | "triple" | "quad" | "other";
export type ImportKindCode = "rooming" | "apis" | "excursion";

/** A document row: table cells, a paragraph, or a PDF line split into blocks. */
export interface DocRow {
  cells: string[];
  source: "table" | "para" | "pdf" | "sheet";
  /** Index of the table (docx / sheet) the row comes from. */
  table?: number;
}

export interface PdfItem {
  x: number;
  y: number;
  w: number;
  text: string;
  /** Already complete block (phrase recognized by OCR): never merged with its neighbors. */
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
  /** Structured tables (docx, Excel sheets, CSV). */
  tables: string[][][];
  /** PDF lines with positions, for column-based reading. */
  pdfLines?: PdfLine[];
  /** No usable text: needs OCR or AI reading (scan, photo). */
  needsOcr: boolean;
  text: string;
}

/** A traveler as read from a document (values already normalized). */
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
  /** Room grouping (rooming list): same value = same room. */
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
    /** Number of people stated by the document (consistency check). */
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
