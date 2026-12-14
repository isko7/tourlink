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
  civility: z.string().nullable().describe("Mr, Mme, Mlle or Enf"),
  last_name: z.string().describe("Last name in UPPERCASE"),
  first_name: z.string().describe("First name(s)"),
  maiden_name: z.string().nullable(),
  gender: z.enum(["H", "F"]).nullable().describe("H = male, F = female"),
  birth_date: z.string().nullable().describe("YYYY-MM-DD"),
  birth_place: z.string().nullable(),
  nationality: z.string().nullable().describe("ISO 3166 alpha-2 country code, e.g. FR"),
  doc_type: z.enum(["P", "I"]).nullable().describe("P = passport, I = national identity card"),
  doc_number: z.string().nullable(),
  doc_issue_date: z.string().nullable().describe("YYYY-MM-DD"),
  doc_expiry_date: z.string().nullable().describe("YYYY-MM-DD"),
  doc_issue_place: z.string().nullable(),
  departure_city: z.string().nullable(),
  is_tour_leader: z.boolean(),
  room_number: z.number().int().nullable().describe("Same number for people sharing a room"),
  room_type: z.enum(["single", "double", "twin", "triple", "quad", "other"]).nullable(),
});

const ResultSchema = z.object({
  people: z.array(PersonSchema),
  excursion_name: z.string().nullable(),
  declared_total: z.number().int().nullable().describe("Total number of people stated by the document"),
  notes: z.array(z.string()).describe("Short points of attention for the user, written in French"),
});

const KIND_INSTRUCTIONS: Record<ImportKindCode, string> = {
  rooming:
    "The document is a ROOMING LIST (room allocation). Each line or block of the list is one room: " +
    "give the same room_number to everyone in the same room, and set room_type (single = individual room, " +
    "double = one large bed, twin = two beds, triple, quad). Record the departure city when it is given.",
  apis:
    "The document is an APIS list (passenger identity data for the airline). For each person, record the full " +
    "civil status and the identity document (type, number, issue and expiry dates, place of issue).",
  excursion:
    "The document is a list of people signed up for an EXCURSION. Record each person and the excursion name.",
};

const SYSTEM =
  "You extract traveler lists from French travel agency documents so they can be merged into a group file. " +
  "Copy names exactly, without translating or correcting them. Last names are often uppercase and placed before " +
  "the first name. Ignore headers, agency addresses, totals and legends. " +
  "\"TL\" or \"Tour Leader\" denotes the tour leader: set is_tour_leader = true (the name may be empty). " +
  "Dates in the documents use the French DD/MM/YYYY format: convert them to YYYY-MM-DD. " +
  "Leave a field null when it does not appear in the document rather than guessing it. " +
  "Write the notes in French, as they are shown to French-speaking users.";

function mediaTypeFor(fileName: string): "image/png" | "image/jpeg" | "image/webp" | "image/gif" {
  const ext = fileName.toLowerCase().split(".").pop();
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  return "image/jpeg";
}

/** Reads a document with Claude (native or scanned PDF, photo, or already extracted text). */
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
