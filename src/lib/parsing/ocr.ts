import "server-only";
import path from "node:path";
import type { Worker } from "tesseract.js";
import { docFromLines, groupLines, UnsupportedFileError } from "./extract";
import type { ExtractedDoc, PdfItem, PdfLine } from "./types";

/**
 * OCR gratuit et local (Tesseract, modèle français embarqué) pour les PDF scannés et les photos.
 * Les mots reconnus sont replacés dans un repère « page A4 en points » puis passent par les mêmes
 * lecteurs que le texte d'un PDF natif (lignes, colonnes, sections de chambres…).
 */

const A4_WIDTH_PT = 595;
const MAX_PAGES = 20;
/** Résolution de rendu des PDF scannés : 2,5 × 72 dpi = 180 dpi, bon compromis précision / vitesse. */
const PDF_RENDER_SCALE = 2.5;

let workerPromise: Promise<Worker> | null = null;

/** Un seul moteur par instance de serveur, réutilisé d'une requête à l'autre (le chargement du modèle prend ~1 s). */
function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker, OEM, PSM } = await import("tesseract.js");
      const langPath = path.join(process.cwd(), "node_modules/@tesseract.js-data/fra/4.0.0_best_int");
      const worker = await createWorker("fra", OEM.LSTM_ONLY, { langPath, gzip: true, cacheMethod: "none" });
      await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO, preserve_interword_spaces: "1" });
      return worker;
    })().catch((e) => {
      workerPromise = null;
      throw e;
    });
  }
  return workerPromise;
}

// Les pages d'une même instance sont lues l'une après l'autre (un seul moteur).
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

export interface OcrStats {
  pages: number;
  confidence: number;
  ms: number;
}

async function recognizePage(image: Buffer, pageNo: number, pixelsPerPoint: number): Promise<{ lines: PdfLine[]; confidence: number }> {
  const worker = await getWorker();
  const { data } = await serial(async () => {
    await worker.setParameters({ user_defined_dpi: String(Math.round(pixelsPerPoint * 72)) });
    return worker.recognize(image, { rotateAuto: true }, { blocks: true, text: false });
  });
  const items: (PdfItem & { h: number })[] = [];
  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs) {
      for (const line of para.lines) {
        // Les mots séparés par un espace normal forment une expression (comme dans un PDF natif) ;
        // un écart plus large marque un changement de colonne.
        const lineHeight = Math.max(1, line.bbox.y1 - line.bbox.y0);
        let cur: { x0: number; x1: number; y0: number; y1: number; text: string } | null = null;
        const flush = () => {
          if (!cur) return;
          items.push({
            x: cur.x0 / pixelsPerPoint,
            // y vers le haut, comme dans un PDF ; centre du texte pour regrouper les lignes
            y: -((cur.y0 + cur.y1) / 2) / pixelsPerPoint,
            w: (cur.x1 - cur.x0) / pixelsPerPoint,
            h: (cur.y1 - cur.y0) / pixelsPerPoint,
            text: cur.text,
            whole: true,
          });
          cur = null;
        };
        for (const w of line.words) {
          // Traits de tableau lus comme du texte (« | », « [ ») : retirés, et ils séparent les colonnes.
          const text = w.text.trim().replace(/^[|[\]{}]+|[|[\]{}]+$/g, "");
          const isRule = /^[|[\]{}]/.test(w.text.trim()) || /[|[\]{}]$/.test(w.text.trim());
          if (!text || w.confidence < 20 || /^[|[\]{}_—–-]+$/.test(text)) {
            flush();
            continue;
          }
          const { x0, y0, x1, y1 } = w.bbox;
          if (cur && !isRule && x0 - cur.x1 <= lineHeight * 0.6) {
            cur.text += " " + text;
            cur.x1 = x1;
            cur.y0 = Math.min(cur.y0, y0);
            cur.y1 = Math.max(cur.y1, y1);
          } else {
            flush();
            cur = { x0, x1, y0, y1, text };
          }
        }
        flush();
      }
    }
  }
  return { lines: groupLines(pageNo, items, 0.5), confidence: data.confidence };
}

/** Prépare une photo / image : orientation conservée, agrandie si trop petite pour une bonne lecture. */
async function prepareImage(buf: Buffer): Promise<{ png: Buffer; pixelsPerPoint: number }> {
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  let img;
  try {
    img = await loadImage(buf);
  } catch {
    throw new UnsupportedFileError("Image illisible (formats acceptés : PNG, JPEG, WebP).");
  }
  const scale = img.width < 1600 ? Math.min(3, 1600 / img.width) : 1;
  const canvas = createCanvas(Math.round(img.width * scale), Math.round(img.height * scale));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  // Niveaux de gris + filtre médian 3×3 : supprime le grain des photos sans effacer les lettres.
  const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
  denoise(frame.data, canvas.width, canvas.height);
  ctx.putImageData(frame, 0, 0);
  return { png: canvas.toBuffer("image/png"), pixelsPerPoint: canvas.width / A4_WIDTH_PT };
}

function denoise(rgba: Uint8ClampedArray, w: number, h: number) {
  const gray = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) gray[i] = (rgba[i * 4] * 299 + rgba[i * 4 + 1] * 587 + rgba[i * 4 + 2] * 114) / 1000;
  const win = new Uint8Array(9);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = gray[y * w + x];
      if (x > 0 && y > 0 && x < w - 1 && y < h - 1) {
        let k = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) win[k++] = gray[(y + dy) * w + x + dx];
        win.sort();
        v = win[4];
      }
      const o = (y * w + x) * 4;
      rgba[o] = rgba[o + 1] = rgba[o + 2] = v;
      rgba[o + 3] = 255;
    }
  }
}

/** Lit un PDF scanné ou une image par OCR et renvoie un document exploitable par les lecteurs habituels. */
export async function ocrDocument(buf: Buffer, format: ExtractedDoc["format"]): Promise<{ doc: ExtractedDoc; stats: OcrStats }> {
  const t0 = Date.now();
  const lines: PdfLine[] = [];
  const confidences: number[] = [];
  let pages = 0;

  if (format === "pdf") {
    const { getDocumentProxy, renderPageAsImage } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(buf), { verbosity: 0 });
    pages = Math.min(pdf.numPages, MAX_PAGES);
    for (let p = 1; p <= pages; p++) {
      const png = await renderPageAsImage(pdf, p, {
        canvasImport: () => import("@napi-rs/canvas"),
        scale: PDF_RENDER_SCALE,
      });
      const r = await recognizePage(Buffer.from(png), p, PDF_RENDER_SCALE);
      lines.push(...r.lines);
      confidences.push(r.confidence);
    }
    await pdf.cleanup();
  } else if (format === "image") {
    const { png, pixelsPerPoint } = await prepareImage(buf);
    const r = await recognizePage(png, 1, pixelsPerPoint);
    lines.push(...r.lines);
    confidences.push(r.confidence);
    pages = 1;
  } else {
    throw new UnsupportedFileError("L'OCR ne s'applique qu'aux PDF scannés et aux images.");
  }

  const doc = docFromLines(format, lines);
  return {
    doc: { ...doc, needsOcr: false },
    stats: {
      pages,
      confidence: confidences.length ? Math.round(confidences.reduce((a, b) => a + b, 0) / confidences.length) : 0,
      ms: Date.now() - t0,
    },
  };
}
