import "server-only";
import type { Borders, Fill, Workbook, Worksheet } from "exceljs";
import { frDate } from "@/lib/parsing/normalize";
import { APIS_HEADERS, ROOM_TYPE_LABEL, type ApisRow, type ExcursionModel, type RoomingModel } from "./model";

async function newWorkbook(): Promise<Workbook> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "TourLink";
  wb.created = new Date();
  return wb;
}

const solid = (hex: string): Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb: `FF${hex}` } });
const thin: Partial<Borders> = {
  top: { style: "thin", color: { argb: "FFBFBFBF" } },
  bottom: { style: "thin", color: { argb: "FFBFBFBF" } },
  left: { style: "thin", color: { argb: "FFBFBFBF" } },
  right: { style: "thin", color: { argb: "FFBFBFBF" } },
};

/** ISO date → real Excel date (displayed DD/MM/YYYY). */
function xlDate(iso: string | null): Date | null {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function safeSheetName(name: string, used: Set<string>) {
  const base = name.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 28) || "Feuille";
  let n = base;
  let i = 2;
  while (used.has(n.toLowerCase())) n = `${base.slice(0, 26)} ${i++}`;
  used.add(n.toLowerCase());
  return n;
}

/* ------------------------------------------------------------------ */

export async function apisXlsx(rows: ApisRow[]): Promise<Buffer> {
  const wb = await newWorkbook();
  const ws = wb.addWorksheet("APIS Fusionnés", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.addRow([...APIS_HEADERS]);
  ws.getRow(1).font = { bold: true };
  for (const r of rows) {
    ws.addRow([
      r.maidenName || null,
      r.lastName,
      r.firstName,
      r.gender || null,
      xlDate(r.birthDate),
      r.birthPlace || null,
      r.nationality || null,
      r.docType || null,
      r.docNumber || null,
      xlDate(r.docIssueDate),
      xlDate(r.docExpiryDate),
    ]);
  }
  for (const c of [5, 10, 11]) ws.getColumn(c).numFmt = "dd/mm/yyyy";
  const widths = [14, 16, 16, 8, 16, 20, 12, 8, 14, 14, 15];
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: APIS_HEADERS.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function apisCsv(rows: ApisRow[]): Buffer {
  const esc = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [APIS_HEADERS.join(";")];
  for (const r of rows) {
    lines.push(
      [
        r.maidenName,
        r.lastName,
        r.firstName,
        r.gender,
        frDate(r.birthDate),
        r.birthPlace,
        r.nationality,
        r.docType,
        r.docNumber,
        frDate(r.docIssueDate),
        frDate(r.docExpiryDate),
      ]
        .map((v) => esc(v ?? ""))
        .join(";"),
    );
  }
  // UTF-8 BOM so Excel opens accented characters correctly.
  return Buffer.from("﻿" + lines.join("\r\n") + "\r\n", "utf8");
}

/* ------------------------------------------------------------------ */

export async function roomingXlsx(m: RoomingModel): Promise<Buffer> {
  const wb = await newWorkbook();
  const ws = wb.addWorksheet("Rooming list", { pageSetup: { orientation: "portrait", fitToPage: true, fitToWidth: 1 } });
  ws.columns = [{ width: 7 }, { width: 12 }, { width: 62 }, { width: 22 }, { width: 16 }];
  ws.addRow([m.issuer]).font = { bold: true };
  ws.addRow([m.dateLabel]);
  ws.addRow([]);
  const t = ws.addRow([m.title]);
  t.font = { bold: true, size: 14, color: { argb: "FF1F3864" } };
  ws.addRow([m.tripLine]).font = { bold: true };
  ws.addRow([]);
  const head = ws.addRow(["N°", "Type", "Nom(s)", m.showDeparture ? "Départ" : "", "Agence"]);
  head.font = { bold: true };
  head.eachCell((c) => (c.border = thin));
  const writeLines = (label: string, lines: RoomingModel["unassigned"]) => {
    for (const l of lines) {
      const r = ws.addRow([l.number, label, l.names, m.showDeparture ? l.departure ?? "" : "", l.agency.shortName]);
      r.getCell(3).fill = solid(l.color);
      r.eachCell({ includeEmpty: true }, (c) => (c.border = thin));
      r.getCell(3).alignment = { wrapText: true, vertical: "middle" };
    }
  };
  for (const s of m.sections) {
    writeLines(ROOM_TYPE_LABEL[s.type], s.lines);
    ws.addRow(["", "", `TOTAL ${s.label} = ${s.lines.length}`]).font = { bold: true };
  }
  if (m.unassigned.length) writeLines("Sans chambre", m.unassigned);
  ws.addRow([]);
  ws.addRow([m.totalLine]);
  ws.addRow([]);
  const leg = ws.addRow(["Légende :"]);
  leg.font = { bold: true };
  for (const l of m.legend) ws.addRow(["", "", l.text]).getCell(3).font = { bold: true, color: { argb: `FF${l.color}` } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ------------------------------------------------------------------ */

function writeExcursionSheet(ws: Worksheet, m: ExcursionModel) {
  ws.columns = [{ width: 3 }, { width: 5 }, { width: 8.5 }, { width: 22 }, { width: 18 }, { width: 10 }, { width: 14 }];
  ws.getCell("B2").value = m.title;
  ws.getCell("B2").font = { bold: true, size: 12 };
  ws.getCell("F2").value = m.updatedLabel;
  const header = ["N°", "M.MME", "NOM", "PRENOM", "GENRE"];
  header.forEach((h, i) => {
    const c = ws.getCell(4, 2 + i);
    c.value = h;
    c.font = { bold: true };
    c.fill = solid("D9D9D9");
    c.border = thin;
  });
  let row = 5;
  for (const l of m.lines) {
    const vals = [l.n, l.civility, l.lastName, l.firstName, l.gender];
    vals.forEach((v, i) => {
      const c = ws.getCell(row, 2 + i);
      c.value = v;
      c.border = thin;
      if (l.color) c.fill = solid(l.color);
    });
    if (l.tourLeader) {
      ws.getCell(row, 7).value = "Tour Leader";
      ws.getCell(row, 7).font = { bold: true };
    }
    row++;
  }
  row++;
  ws.getCell(row, 4).value = m.legend;
  ws.getCell(row, 4).font = { bold: true };
}

export async function excursionsXlsx(models: ExcursionModel[]): Promise<Buffer> {
  const wb = await newWorkbook();
  const used = new Set<string>();
  for (const m of models) writeExcursionSheet(wb.addWorksheet(safeSheetName(m.name, used)), m);
  if (!models.length) wb.addWorksheet("Excursions");
  return Buffer.from(await wb.xlsx.writeBuffer());
}
