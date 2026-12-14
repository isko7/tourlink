import "server-only";
import { frDate } from "@/lib/parsing/normalize";
import { APIS_HEADERS, type ApisRow, type ExcursionModel, type RoomingModel } from "./model";

const STANDARD_FONTS = new Set(["Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique"]);

type Content = Record<string, unknown> | string | Content[];

let fontsRegistered: Promise<void> | null = null;

/**
 * pdfkit (used by pdfmake) is bundled into the server code, so it cannot load its standard
 * font metrics from its own package folder: they are imported and registered explicitly.
 */
function registerStandardFonts(): Promise<void> {
  fontsRegistered ??= (async () => {
    const [regular, bold, italic, boldItalic] = await Promise.all([
      import("pdfkit/standard-fonts/Helvetica"),
      import("pdfkit/standard-fonts/HelveticaBold"),
      import("pdfkit/standard-fonts/HelveticaOblique"),
      import("pdfkit/standard-fonts/HelveticaBoldOblique"),
    ]);
    // require() on purpose: pdfmake loads pdfkit's CommonJS build, and the fonts must be
    // registered on that same instance (import() would resolve the separate ES build).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { registerStdFonts } = require("pdfkit") as { registerStdFonts(...fonts: object[]): void };
    registerStdFonts(regular.default, bold.default, italic.default, boldItalic.default);
  })().catch((e) => {
    fontsRegistered = null;
    throw e;
  });
  return fontsRegistered;
}

/** pdfmake (standard Helvetica font: nothing to embed, generated in a few milliseconds). */
async function render(docDefinition: Record<string, unknown>): Promise<Buffer> {
  await registerStandardFonts();
  const pdfmake = (await import("pdfmake")).default as unknown as {
    addFonts(f: unknown): void;
    setUrlAccessPolicy?(cb: (url: string) => boolean): void;
    setLocalAccessPolicy?(cb: (path: string) => boolean): void;
    createPdf(def: unknown): { getBuffer(): Promise<Buffer> };
  };
  pdfmake.addFonts({
    Helvetica: { normal: "Helvetica", bold: "Helvetica-Bold", italics: "Helvetica-Oblique", bolditalics: "Helvetica-BoldOblique" },
  });
  // No disk or network access from a document, except the standard PDF fonts.
  pdfmake.setUrlAccessPolicy?.(() => false);
  pdfmake.setLocalAccessPolicy?.((path) => STANDARD_FONTS.has(path));
  return pdfmake.createPdf({ defaultStyle: { font: "Helvetica", fontSize: 10 }, ...docDefinition }).getBuffer();
}

const hex = (c: string) => `#${c}`;

export async function roomingPdf(m: RoomingModel): Promise<Buffer> {
  const content: Content[] = [
    { text: m.issuer, bold: true, fontSize: 11 },
    { text: m.dateLabel, margin: [0, 2, 0, 14] },
    { text: m.title, bold: true, fontSize: 14, alignment: "center", color: "#1F3864" },
    { text: m.tripLine, bold: true, alignment: "center", margin: [0, 4, 0, 16] },
  ];
  const table = (lines: RoomingModel["unassigned"]) => ({
    table: {
      widths: [32, "*", m.showDeparture ? 120 : 0],
      body: lines.map((l) => [
        { text: l.number },
        { text: l.names, fillColor: hex(l.color) },
        { text: m.showDeparture ? l.departure ?? "" : "" },
      ]),
    },
    layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingTop: () => 3, paddingBottom: () => 3 },
  });
  for (const s of m.sections) {
    content.push({ text: s.label, bold: true, margin: [0, 6, 0, 4] });
    content.push(table(s.lines));
    content.push({ text: `TOTAL ${s.label} = ${s.lines.length}`, bold: true, margin: [0, 4, 0, 8] });
  }
  if (m.unassigned.length) {
    content.push({ text: "Sans chambre attribuée", bold: true, margin: [0, 6, 0, 4] });
    content.push(table(m.unassigned));
  }
  content.push({ text: m.totalLine, margin: [0, 12, 0, 8] });
  content.push({
    text: [
      "Légende : ",
      ...m.legend.flatMap((l, i) => [...(i ? [" – "] : []), { text: l.text, bold: true, color: hex(l.color) }]),
    ],
  });
  return render({ info: { title: m.title, creator: "TourLink" }, pageMargins: [48, 40, 48, 40], content });
}

export async function excursionsPdf(models: ExcursionModel[]): Promise<Buffer> {
  const content: Content[] = [];
  models.forEach((m, i) => {
    content.push({
      columns: [
        { text: m.title, bold: true, fontSize: 13 },
        { text: m.updatedLabel, alignment: "right", width: 140 },
      ],
      margin: [0, 0, 0, 12],
      ...(i ? { pageBreak: "before" } : {}),
    });
    const header = ["N°", "M.MME", "NOM", "PRENOM", "GENRE", ""].map((h) => ({ text: h, bold: true, fillColor: h ? "#D9D9D9" : undefined }));
    content.push({
      table: {
        headerRows: 1,
        widths: [24, 44, 140, 120, 44, "*"],
        body: [
          header,
          ...m.lines.map((l) => {
            const fill = l.color ? hex(l.color) : undefined;
            return [
              { text: String(l.n), fillColor: fill },
              { text: l.civility, fillColor: fill },
              { text: l.lastName, fillColor: fill },
              { text: l.firstName, fillColor: fill },
              { text: l.gender, fillColor: fill },
              { text: l.tourLeader ? "Tour Leader" : "", bold: true },
            ];
          }),
        ],
      },
      layout: {
        hLineColor: () => "#BFBFBF",
        vLineColor: () => "#BFBFBF",
        hLineWidth: (i: number, node: { table: { body: unknown[] } }) => (i <= node.table.body.length ? 0.5 : 0),
        vLineWidth: (i: number) => (i < 6 ? 0.5 : 0),
      },
    });
    content.push({ text: m.legend, bold: true, margin: [0, 12, 0, 0] });
  });
  if (!content.length) content.push("Aucune excursion.");
  return render({ info: { title: "Excursions", creator: "TourLink" }, pageMargins: [40, 40, 40, 40], content });
}

export async function apisPdf(rows: ApisRow[], title: string): Promise<Buffer> {
  return render({
    info: { title, creator: "TourLink" },
    pageOrientation: "landscape",
    pageMargins: [24, 32, 24, 32],
    defaultStyle: { font: "Helvetica", fontSize: 8 },
    content: [
      { text: title, bold: true, fontSize: 12, margin: [0, 0, 0, 10] },
      {
        table: {
          headerRows: 1,
          widths: [62, 70, 70, 28, 52, "*", 40, 28, 60, 52, 52],
          body: [
            APIS_HEADERS.map((h) => ({ text: h, bold: true, fillColor: "#D9D9D9" })),
            ...rows.map((r) => [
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
            ]),
          ],
        },
        layout: { hLineColor: () => "#BFBFBF", vLineColor: () => "#BFBFBF", hLineWidth: () => 0.5, vLineWidth: () => 0.5 },
      },
    ],
  });
}
