import "server-only";
import { aiAvailable, parseWithAi } from "./ai";
import { extractDocument, UnsupportedFileError } from "./extract";
import { parseApis, parseExcursion, parseRooming } from "./heuristics";
import type { ExtractedDoc, ImportKindCode, ParseResult } from "./types";

export { UnsupportedFileError } from "./extract";
export { aiAvailable } from "./ai";
export type * from "./types";

export interface ParseOptions {
  /** "auto" : lecteurs intégrés puis IA si rien n'est trouvé ; "ai" : IA directement ; "parser" : jamais d'IA. */
  mode?: "auto" | "ai" | "parser";
}

/**
 * Lit un fichier d'agence (Word, Excel, CSV, PDF, image) et renvoie les voyageurs normalisés.
 * Les lecteurs intégrés sont rapides et gratuits ; la lecture IA prend le relais pour les scans,
 * les photos et les mises en page que les lecteurs ne reconnaissent pas.
 */
export async function parseFile(
  kind: ImportKindCode,
  buf: Buffer,
  fileName: string,
  mime: string | null,
  opts: ParseOptions = {},
): Promise<ParseResult> {
  const mode = opts.mode ?? "auto";
  const doc: ExtractedDoc = await extractDocument(buf, fileName, mime);

  if (mode === "ai" || doc.needsOcr) {
    if (!aiAvailable()) {
      throw new UnsupportedFileError(
        doc.needsOcr
          ? "Ce fichier ne contient pas de texte (scan ou photo) : la lecture IA n'est pas configurée sur ce serveur."
          : "La lecture IA n'est pas configurée sur ce serveur (clé ANTHROPIC_API_KEY absente).",
      );
    }
    return parseWithAi(kind, buf, fileName, doc);
  }

  const result = kind === "rooming" ? parseRooming(doc) : kind === "apis" ? parseApis(doc) : parseExcursion(doc);
  const looksIncomplete =
    result.people.length === 0 ||
    (result.meta.declaredTotal != null &&
      result.meta.declaredTotal !== result.people.length &&
      result.meta.declaredTotal !== result.people.filter((p) => !p.isTourLeader).length);

  if (mode === "auto" && looksIncomplete && aiAvailable()) {
    try {
      const ai = await parseWithAi(kind, buf, fileName, doc);
      if (ai.people.length >= result.people.length) {
        ai.warnings.unshift("Mise en page non reconnue par les lecteurs intégrés : lecture effectuée par l'IA, vérifiez l'aperçu.");
        return ai;
      }
    } catch (e) {
      result.warnings.push(`Lecture IA impossible : ${(e as Error).message}`);
    }
  }
  if (result.people.length === 0) {
    result.warnings.push(
      aiAvailable()
        ? "Aucun voyageur trouvé dans ce fichier."
        : "Aucun voyageur trouvé. La lecture IA (non configurée) permettrait de traiter ce format.",
    );
  }
  return result;
}
