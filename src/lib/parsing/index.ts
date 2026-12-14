import "server-only";
import { aiAvailable, parseWithAi } from "./ai";
import { extractDocument, UnsupportedFileError } from "./extract";
import { ocrDocument } from "./ocr";
import { parseApis, parseExcursion, parseRooming } from "./heuristics";
import type { ExtractedDoc, ImportKindCode, ParseResult } from "./types";

export { UnsupportedFileError } from "./extract";
export { aiAvailable } from "./ai";
export type * from "./types";

export interface ParseOptions {
  /** "auto" : lecteurs intégrés (+ OCR pour les scans), IA en dernier recours ; "ai" : IA directement. */
  mode?: "auto" | "ai" | "parser";
}

function runReaders(kind: ImportKindCode, doc: ExtractedDoc): ParseResult {
  return kind === "rooming" ? parseRooming(doc) : kind === "apis" ? parseApis(doc) : parseExcursion(doc);
}

function looksIncomplete(r: ParseResult) {
  return (
    r.people.length === 0 ||
    (r.meta.declaredTotal != null &&
      r.meta.declaredTotal !== r.people.length &&
      r.meta.declaredTotal !== r.people.filter((p) => !p.isTourLeader).length)
  );
}

/**
 * Lit un fichier d'agence (Word, Excel, CSV, PDF, scan, photo) et renvoie les voyageurs normalisés.
 * 1. Texte natif (Word, Excel, CSV, PDF) : lecteurs intégrés, gratuits et instantanés.
 * 2. Scan ou photo : OCR local gratuit (Tesseract), puis les mêmes lecteurs.
 * 3. Lecture IA, seulement si une clé est configurée et que les étapes précédentes n'ont pas suffi
 *    (ou si l'utilisateur la demande).
 */
export async function parseFile(
  kind: ImportKindCode,
  buf: Buffer,
  fileName: string,
  mime: string | null,
  opts: ParseOptions = {},
): Promise<ParseResult> {
  const mode = opts.mode ?? "auto";
  let doc: ExtractedDoc = await extractDocument(buf, fileName, mime);

  if (mode === "ai") {
    if (!aiAvailable()) throw new UnsupportedFileError("La lecture IA n'est pas configurée sur ce serveur (clé ANTHROPIC_API_KEY absente).");
    return parseWithAi(kind, buf, fileName, doc);
  }

  let method: ParseResult["method"] = "parser";
  const ocrWarnings: string[] = [];
  if (doc.needsOcr) {
    const ocr = await ocrDocument(buf, doc.format);
    doc = ocr.doc;
    method = "ocr";
    ocrWarnings.push(
      `Document scanné lu par OCR (${ocr.stats.pages} page${ocr.stats.pages > 1 ? "s" : ""}, fiabilité ${ocr.stats.confidence} %) : vérifiez l'orthographe des noms et les dates.`,
    );
  }

  const result = runReaders(kind, doc);
  result.method = method;
  result.warnings.unshift(...ocrWarnings);

  if (mode === "auto" && looksIncomplete(result) && aiAvailable()) {
    try {
      const ai = await parseWithAi(kind, buf, fileName, doc.format === "image" ? null : doc);
      if (ai.people.length >= result.people.length) {
        ai.warnings.unshift(
          method === "ocr"
            ? "L'OCR n'a pas suffi : lecture effectuée par l'IA, vérifiez l'aperçu."
            : "Mise en page non reconnue par les lecteurs intégrés : lecture effectuée par l'IA, vérifiez l'aperçu.",
        );
        return ai;
      }
    } catch (e) {
      result.warnings.push(`Lecture IA impossible : ${(e as Error).message}`);
    }
  }
  if (result.people.length === 0) {
    result.warnings.push(
      method === "ocr"
        ? "Aucun voyageur reconnu par l'OCR : le scan est peut-être trop flou ou de travers. Essayez un scan à 300 dpi, bien droit."
        : "Aucun voyageur trouvé dans ce fichier.",
    );
  }
  return result;
}
