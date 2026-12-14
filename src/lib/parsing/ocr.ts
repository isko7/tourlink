import "server-only";
import path from "node:path";
import type { Worker } from "tesseract.js";
import { docFromLines, groupLines, UnsupportedFileError } from "./extract";
import type { ExtractedDoc, PdfItem, PdfLine } from "./types";

/**
 * Free, local OCR (Tesseract with a bundled French model) for scanned PDFs and photos.
 * Recognized words are mapped onto an "A4 page in points" coordinate system, then go through the
 * same readers as native PDF text (lines, columns, room sections…).
 */

const A4_WIDTH_PT = 595;
const MAX_PAGES = 20;
/** Render resolution for scanned PDFs: 2.5 × 72 dpi = 180 dpi, a good accuracy / speed trade-off. */
const PDF_RENDER_SCALE = 2.5;

let workerPromise: Promise<Worker> | null = null;

/** One engine per server instance, reused across requests (loading the model takes ~1 s). */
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

// Pages on the same instance are read one after another (single engine).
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
        // Words separated by a normal space form a phrase (as in a native PDF);
        // a wider gap marks a column change.
        const lineHeight = Math.max(1, line.bbox.y1 - line.bbox.y0);
        let cur: { x0: number; x1: number; y0: number; y1: number; text: string } | null = null;
        const flush = () => {
          if (!cur) return;
          items.push({
            x: cur.x0 / pixelsPerPoint,
            // y upward as in a PDF; text center used to group lines
            y: -((cur.y0 + cur.y1) / 2) / pixelsPerPoint,
            w: (cur.x1 - cur.x0) / pixelsPerPoint,
            h: (cur.y1 - cur.y0) / pixelsPerPoint,
            text: cur.text,
            whole: true,
          });
          cur = null;
        };
        for (const w of line.words) {
          // Table rules read as text ("|", "["): removed, and treated as column separators.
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

/** Prepares a photo / image: orientation kept, upscaled when too small to read well. */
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
  // Grayscale + 3×3 median filter: removes photo grain without erasing letters.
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

/** Reads a scanned PDF or an image with OCR and returns a document the regular readers can use. */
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
