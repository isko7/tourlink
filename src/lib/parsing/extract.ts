import JSZip from "jszip";
import { XMLParser } from "fast-xml-parser";
import Papa from "papaparse";
import { cleanSpaces, normDate } from "./normalize";
import type { DocRow, ExtractedDoc, PdfItem, PdfLine } from "./types";

export class UnsupportedFileError extends Error {}

export type FileFormat = ExtractedDoc["format"];

export function detectFormat(fileName: string, mime?: string | null): FileFormat {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (ext === "docx" || mime?.includes("wordprocessingml")) return "docx";
  if (ext === "xlsx" || ext === "xlsm" || mime?.includes("spreadsheetml")) return "xlsx";
  if (ext === "csv" || ext === "tsv" || mime === "text/csv") return "csv";
  if (ext === "pdf" || mime === "application/pdf") return "pdf";
  if (["png", "jpg", "jpeg", "webp", "gif"].includes(ext) || mime?.startsWith("image/")) return "image";
  if (ext === "txt" || mime === "text/plain") return "text";
  if (ext === "doc") throw new UnsupportedFileError("Format Word 97-2003 (.doc) : enregistrez le fichier en .docx ou en PDF.");
  if (ext === "xls") throw new UnsupportedFileError("Format Excel 97-2003 (.xls) : enregistrez le fichier en .xlsx ou en CSV.");
  throw new UnsupportedFileError(`Format de fichier non pris en charge (.${ext}).`);
}

export async function extractDocument(buf: Buffer, fileName: string, mime?: string | null): Promise<ExtractedDoc> {
  const format = detectFormat(fileName, mime);
  switch (format) {
    case "docx":
      return extractDocx(buf);
    case "xlsx":
      return extractXlsx(buf);
    case "csv":
      return extractCsv(buf);
    case "pdf":
      return extractPdf(buf);
    case "text":
      return fromRows("text", decodeText(buf).split(/\r?\n/).map((l) => ({ cells: [l], source: "para" as const })), []);
    case "image":
      return { format, rows: [], tables: [], needsOcr: true, text: "" };
  }
}

function fromRows(format: FileFormat, rows: DocRow[], tables: string[][][], pdfLines?: PdfLine[]): ExtractedDoc {
  const clean = rows
    .map((r) => ({ ...r, cells: r.cells.map((c) => cleanSpaces(c)) }))
    .filter((r) => r.cells.some((c) => c));
  const text = clean.map((r) => r.cells.filter(Boolean).join(" | ")).join("\n");
  return { format, rows: clean, tables, pdfLines, needsOcr: text.replace(/\s/g, "").length < 20, text };
}

/* ------------------------------------------------------------------ */
/* Texte brut / CSV                                                     */
/* ------------------------------------------------------------------ */

/** UTF-8 si valide, sinon Windows-1252 (exports Excel français classiques). */
export function decodeText(buf: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}

function extractCsv(buf: Buffer): ExtractedDoc {
  const text = decodeText(buf);
  const parsed = Papa.parse<string[]>(text, { skipEmptyLines: "greedy", delimitersToGuess: [";", ",", "\t", "|"] });
  const table = parsed.data.map((r) => r.map((c) => cleanSpaces(String(c ?? ""))));
  return fromRows("csv", table.map((cells) => ({ cells, source: "sheet" as const, table: 0 })), [table]);
}

/* ------------------------------------------------------------------ */
/* Word (.docx)                                                         */
/* ------------------------------------------------------------------ */

type XNode = Record<string, unknown> & { ":@"?: Record<string, string> };

const xml = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: "",
  trimValues: false,
  processEntities: true,
  parseTagValue: false,
});

function tagOf(n: XNode): string {
  return Object.keys(n).find((k) => k !== ":@") ?? "";
}

function childrenOf(n: XNode): XNode[] {
  const v = n[tagOf(n)];
  return Array.isArray(v) ? (v as XNode[]) : [];
}

const SKIP_TAGS = new Set(["w:delText", "w:instrText", "mc:Fallback", "w:rPr", "w:pPr", "w:tblPr", "w:tcPr", "w:trPr"]);

function docxText(nodes: XNode[]): string {
  let out = "";
  for (const n of nodes) {
    const tag = tagOf(n);
    if (tag === "#text") out += String(n["#text"] ?? "");
    else if (tag === "w:tab" || tag === "w:br" || tag === "w:cr") out += " ";
    else if (tag === "w:p") out += docxText(childrenOf(n)) + " ";
    else if (!SKIP_TAGS.has(tag)) out += docxText(childrenOf(n));
  }
  return out;
}

async function extractDocx(buf: Buffer): Promise<ExtractedDoc> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buf);
  } catch {
    throw new UnsupportedFileError("Fichier Word illisible ou corrompu.");
  }
  const docXml = await zip.file("word/document.xml")?.async("string");
  if (!docXml) throw new UnsupportedFileError("Fichier Word invalide (document.xml absent).");

  const tree = xml.parse(docXml) as XNode[];
  const docNode = tree.find((n) => tagOf(n) === "w:document");
  const body = docNode ? childrenOf(docNode).find((n) => tagOf(n) === "w:body") : undefined;
  const rows: DocRow[] = [];
  const tables: string[][][] = [];

  const walk = (nodes: XNode[]) => {
    for (const n of nodes) {
      const tag = tagOf(n);
      if (tag === "w:p") {
        rows.push({ cells: [docxText(childrenOf(n))], source: "para" });
      } else if (tag === "w:tbl") {
        const t: string[][] = [];
        const tIndex = tables.length;
        tables.push(t);
        for (const tr of childrenOf(n).filter((c) => tagOf(c) === "w:tr")) {
          const cells = childrenOf(tr)
            .filter((c) => tagOf(c) === "w:tc" || tagOf(c) === "w:sdt")
            .map((tc) => cleanSpaces(docxText(childrenOf(tc))));
          t.push(cells);
          rows.push({ cells, source: "table", table: tIndex });
        }
      } else if (tag === "w:sdt" || tag === "w:sdtContent" || tag === "w:customXml") {
        walk(childrenOf(n));
      }
    }
  };
  if (body) walk(childrenOf(body));
  return fromRows("docx", rows, tables);
}

/* ------------------------------------------------------------------ */
/* Excel (.xlsx)                                                        */
/* ------------------------------------------------------------------ */

function cellToString(v: unknown): string {
  if (v == null) return "";
  if (v instanceof Date) return normDate(v) ?? "";
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((r) => r.text).join("");
    if ("result" in o) return cellToString(o.result);
    if ("text" in o) return cellToString(o.text);
    if ("error" in o) return "";
    return "";
  }
  return String(v);
}

async function extractXlsx(buf: Buffer): Promise<ExtractedDoc> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    throw new UnsupportedFileError("Fichier Excel illisible ou corrompu.");
  }
  const rows: DocRow[] = [];
  const tables: string[][][] = [];
  wb.eachSheet((ws) => {
    const t: string[][] = [];
    const tIndex = tables.length;
    tables.push(t);
    ws.eachRow({ includeEmpty: false }, (row) => {
      const cells: string[] = [];
      for (let c = 1; c <= ws.columnCount; c++) cells.push(cleanSpaces(cellToString(row.getCell(c).value)));
      t.push(cells);
      rows.push({ cells, source: "sheet", table: tIndex });
    });
  });
  return fromRows("xlsx", rows, tables);
}

/* ------------------------------------------------------------------ */
/* PDF (texte natif)                                                    */
/* ------------------------------------------------------------------ */

async function extractPdf(buf: Buffer): Promise<ExtractedDoc> {
  const { getDocumentProxy } = await import("unpdf");
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(buf), { verbosity: 0 });
  } catch {
    throw new UnsupportedFileError("Fichier PDF illisible ou protégé.");
  }
  const lines: PdfLine[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const items: (PdfItem & { h: number })[] = [];
    for (const it of content.items as { str?: string; transform: number[]; width: number; height: number }[]) {
      if (!it.str || !it.str.trim()) continue;
      items.push({ x: it.transform[4], y: it.transform[5], w: it.width, h: Math.abs(it.height) || 8, text: it.str });
    }
    lines.push(...groupLines(p, items));
    page.cleanup();
  }
  await pdf.cleanup();

  return docFromLines("pdf", lines);
}

/** Construit un document à partir de lignes positionnées (PDF natif ou mots reconnus par OCR). */
export function docFromLines(format: ExtractedDoc["format"], lines: PdfLine[]): ExtractedDoc {
  const rows: DocRow[] = lines.map((l) => ({ cells: pdfLineCells(l), source: "pdf" }));
  return fromRows(format, rows, [], lines);
}

/**
 * Regroupe des fragments de texte positionnés en lignes (y croît vers le haut, comme en PDF).
 * `tolerance` : écart vertical admis, en proportion de la hauteur du texte.
 */
export function groupLines(page: number, items: (PdfItem & { h: number })[], tolerance = 0.3): PdfLine[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const pageLines: (PdfLine & { h: number })[] = [];
  for (const it of sorted) {
    const line = pageLines.find((l) => Math.abs(l.y - it.y) <= Math.max(1.5, Math.min(l.h, it.h) * tolerance));
    if (line) line.items.push(it);
    else pageLines.push({ page, y: it.y, h: it.h, items: [it] });
  }
  return pageLines
    .sort((a, b) => b.y - a.y)
    .map((l) => ({
      page: l.page,
      y: l.y,
      items: l.items.sort((a, b) => a.x - b.x).map(({ x, y, w, text, whole }) => ({ x, y, w, text, ...(whole ? { whole } : {}) })),
    }));
}

/** Découpe une ligne PDF en blocs séparés par un espace horizontal significatif. */
export function pdfLineCells(line: PdfLine): string[] {
  return pdfLineSegments(line).map((s) => s.text);
}

/** Comme pdfLineCells, avec la position de départ de chaque bloc. */
export function pdfLineSegments(line: PdfLine): { x: number; text: string }[] {
  const out: { x: number; text: string }[] = [];
  let cur = "";
  let start = 0;
  let end = -Infinity;
  let prevWhole = false;
  for (const it of line.items) {
    const charW = it.text.length ? it.w / it.text.length : 4;
    const gap = it.x - end;
    if (cur && (it.whole || prevWhole || gap > Math.max(6, charW * 1.5))) {
      out.push({ x: start, text: cur });
      cur = it.text;
      start = it.x;
    } else {
      if (!cur) start = it.x;
      cur += cur && gap > 0.8 && !cur.endsWith(" ") && !it.text.startsWith(" ") ? " " + it.text : it.text;
    }
    end = it.x + it.w;
    prevWhole = Boolean(it.whole);
  }
  if (cur) out.push({ x: start, text: cur });
  return out.map((s) => ({ x: s.x, text: cleanSpaces(s.text) })).filter((s) => s.text);
}
