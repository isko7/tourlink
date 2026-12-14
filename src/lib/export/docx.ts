import "server-only";
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import type { RoomingLine, RoomingModel } from "./model";

const FONT = "Calibri";
const NONE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };

function p(text: string, opts: { bold?: boolean; size?: number; align?: (typeof AlignmentType)[keyof typeof AlignmentType]; after?: number } = {}) {
  return new Paragraph({
    alignment: opts.align,
    spacing: { after: opts.after ?? 80 },
    children: [new TextRun({ text, bold: opts.bold, size: opts.size ?? 22, font: FONT })],
  });
}

function roomTable(lines: RoomingLine[], showDeparture: boolean) {
  const cell = (text: string, width: number, fill?: string) =>
    new TableCell({
      width: { size: width, type: WidthType.PERCENTAGE },
      shading: fill ? { type: ShadingType.CLEAR, color: "auto", fill } : undefined,
      margins: { top: 40, bottom: 40, left: 80, right: 80 },
      children: [new Paragraph({ children: [new TextRun({ text, size: 22, font: FONT })] })],
    });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: NO_BORDERS,
    rows: lines.map(
      (l) =>
        new TableRow({
          children: [
            cell(l.number, 12),
            cell(l.names, showDeparture ? 58 : 70, l.color),
            cell(showDeparture ? l.departure ?? "" : "", showDeparture ? 30 : 18),
          ],
        }),
    ),
  });
}

/** Rooming list fusionnée au format Word (mise en page des listes « REPARTITION DES CHAMBRES »). */
export async function roomingDocx(m: RoomingModel): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [
    p(m.issuer, { bold: true, size: 24 }),
    p(m.dateLabel, { after: 240 }),
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      alignment: AlignmentType.CENTER,
      spacing: { after: 160 },
      children: [new TextRun({ text: m.title, bold: true, size: 28, font: FONT, color: "1F3864" })],
    }),
    p(m.tripLine, { bold: true, align: AlignmentType.CENTER, after: 280 }),
  ];
  for (const s of m.sections) {
    children.push(p(s.label, { bold: true, after: 60 }));
    children.push(roomTable(s.lines, m.showDeparture));
    children.push(p(`TOTAL ${s.label} = ${s.lines.length}`, { bold: true, align: AlignmentType.LEFT, after: 240 }));
  }
  if (m.unassigned.length) {
    children.push(p("Sans chambre attribuée", { bold: true, after: 60 }));
    children.push(roomTable(m.unassigned, m.showDeparture));
    children.push(p("", { after: 200 }));
  }
  children.push(p(m.totalLine, { after: 200 }));
  children.push(
    new Paragraph({
      spacing: { before: 120 },
      children: [
        new TextRun({ text: "Légende : ", size: 22, font: FONT }),
        ...m.legend.flatMap((l, i) => [
          ...(i ? [new TextRun({ text: " – ", size: 22, font: FONT })] : []),
          new TextRun({ text: l.text, size: 22, font: FONT, bold: true, color: l.color }),
        ]),
      ],
    }),
  );

  const doc = new Document({
    creator: "TourLink",
    title: m.title,
    styles: { default: { document: { run: { font: FONT, size: 22 } } } },
    sections: [{ properties: { page: { margin: { top: 1000, bottom: 1000, left: 1100, right: 1100 } } }, children }],
  });
  return Packer.toBuffer(doc);
}
