import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import {
  civilityFromGender,
  genderFromCivility,
  normCity,
  normCivility,
  normDate,
  normDocType,
  normGender,
  normNationality,
  upperName,
} from "./normalize";
import { emptyPerson, type ExtractedDoc, type ImportKindCode, type ParsedPerson, type ParseResult } from "./types";

export function aiAvailable(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

const PersonSchema = z.object({
  civility: z.string().nullable().describe("Mr, Mme, Mlle ou Enf"),
  last_name: z.string().describe("Nom de famille en MAJUSCULES"),
  first_name: z.string().describe("Prénom(s)"),
  maiden_name: z.string().nullable(),
  gender: z.enum(["H", "F"]).nullable(),
  birth_date: z.string().nullable().describe("AAAA-MM-JJ"),
  birth_place: z.string().nullable(),
  nationality: z.string().nullable().describe("Code pays ISO alpha-2, ex. FR"),
  doc_type: z.enum(["P", "I"]).nullable().describe("P = passeport, I = carte d'identité"),
  doc_number: z.string().nullable(),
  doc_issue_date: z.string().nullable().describe("AAAA-MM-JJ"),
  doc_expiry_date: z.string().nullable().describe("AAAA-MM-JJ"),
  doc_issue_place: z.string().nullable(),
  departure_city: z.string().nullable(),
  is_tour_leader: z.boolean(),
  room_number: z.number().int().nullable().describe("Même numéro pour les personnes partageant une chambre"),
  room_type: z.enum(["single", "double", "twin", "triple", "quad", "other"]).nullable(),
});

const ResultSchema = z.object({
  people: z.array(PersonSchema),
  excursion_name: z.string().nullable(),
  declared_total: z.number().int().nullable().describe("Nombre total de personnes annoncé par le document"),
  notes: z.array(z.string()).describe("Points d'attention éventuels (en français, courts)"),
});

const KIND_INSTRUCTIONS: Record<ImportKindCode, string> = {
  rooming:
    "Le document est une ROOMING LIST (répartition des chambres). Chaque ligne ou bloc de la liste est une chambre : " +
    "donne le même room_number à toutes les personnes d'une même chambre, et le room_type (single = individuelle, " +
    "double = grand lit, twin = deux lits, triple, quad). Relève la ville de départ si elle est indiquée.",
  apis:
    "Le document est une liste APIS (identité des passagers pour la compagnie aérienne). Relève pour chaque personne " +
    "l'état civil complet et la pièce d'identité (type, numéro, dates d'émission et d'expiration, lieu d'émission).",
  excursion:
    "Le document est une liste d'inscrits à une EXCURSION. Relève chaque personne inscrite et le nom de l'excursion.",
};

const SYSTEM =
  "Tu extrais des listes de voyageurs à partir de documents d'agences de voyage françaises, pour les fusionner " +
  "dans un dossier de groupe. Recopie les noms exactement, sans les traduire ni les corriger. Les noms de famille " +
  "sont souvent en majuscules et placés avant le prénom. Ignore les en-têtes, adresses d'agence, totaux et légendes. " +
  "Un « TL » ou « Tour Leader » est l'accompagnateur : is_tour_leader = true (son nom peut être vide). " +
  "Les dates sont au format français JJ/MM/AAAA dans les documents : convertis-les en AAAA-MM-JJ. " +
  "Laisse un champ à null s'il n'apparaît pas dans le document plutôt que de le deviner.";

function mediaTypeFor(fileName: string): "image/png" | "image/jpeg" | "image/webp" | "image/gif" {
  const ext = fileName.toLowerCase().split(".").pop();
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  return "image/jpeg";
}

/** Lecture d'un document par Claude (PDF natif ou scanné, photo, ou texte déjà extrait). */
export async function parseWithAi(
  kind: ImportKindCode,
  buf: Buffer,
  fileName: string,
  doc: ExtractedDoc | null,
): Promise<ParseResult> {
  const client = new Anthropic();
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (doc?.format === "pdf" || (!doc && fileName.toLowerCase().endsWith(".pdf"))) {
    content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: buf.toString("base64") } });
  } else if (!doc || doc.format === "image") {
    content.push({ type: "image", source: { type: "base64", media_type: mediaTypeFor(fileName), data: buf.toString("base64") } });
  } else {
    content.push({ type: "text", text: `Contenu du fichier « ${fileName} » (cellules séparées par « | ») :\n\n${doc.text}` });
  }
  content.push({ type: "text", text: KIND_INSTRUCTIONS[kind] });

  const response = await client.beta.messages.parse({
    model: process.env.ANTHROPIC_MODEL || "claude-opus-5-5",
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM,
    output_config: { effort: "low", format: betaZodOutputFormat(ResultSchema) },
    messages: [{ role: "user", content }],
  });

  if (response.stop_reason === "refusal") {
    throw new Error("La lecture IA a été refusée pour ce document.");
  }
  if (response.stop_reason === "max_tokens") {
    throw new Error("Document trop long pour une lecture IA en une fois : découpez-le en plusieurs fichiers.");
  }
  const out = response.parsed_output;
  if (!out) throw new Error("La lecture IA n'a pas renvoyé de résultat exploitable.");

  const people: ParsedPerson[] = out.people.map((r) => {
    const p = emptyPerson();
    p.civility = normCivility(r.civility);
    p.gender = normGender(r.gender) ?? genderFromCivility(p.civility);
    p.civility ??= civilityFromGender(p.gender);
    p.lastName = upperName(r.last_name);
    p.firstName = upperName(r.first_name);
    p.maidenName = r.maiden_name ? upperName(r.maiden_name) : null;
    p.birthDate = normDate(r.birth_date, "birth");
    p.birthPlace = r.birth_place ? upperName(r.birth_place) : null;
    p.nationality = normNationality(r.nationality);
    p.docType = normDocType(r.doc_type) ?? (r.doc_number ? "P" : null);
    p.docNumber = r.doc_number ? r.doc_number.replace(/\s+/g, "").toUpperCase() : null;
    p.docIssueDate = normDate(r.doc_issue_date, "document");
    p.docExpiryDate = normDate(r.doc_expiry_date, "document");
    p.docIssuePlace = r.doc_issue_place ? upperName(r.doc_issue_place) : null;
    p.departureCity = normCity(r.departure_city);
    p.isTourLeader = r.is_tour_leader;
    if (kind === "rooming") {
      p.roomRef = r.room_number != null ? `ai${r.room_number}` : null;
      p.roomType = r.room_type;
    }
    return p;
  });

  return {
    kind,
    method: "ai",
    people,
    warnings: out.notes,
    meta: { excursionName: out.excursion_name, declaredTotal: out.declared_total },
  };
}
