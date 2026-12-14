import { cleanSpaces, matchKey, normDate } from "./normalize";
import {
  declaredPeopleCount,
  detectRoomType,
  findDeparture,
  findPeopleInText,
  isTourLeaderOnly,
  roomTypeFromCount,
} from "./people";
import { pdfTable, readTable } from "./tabular";
import { emptyPerson, type ExtractedDoc, type ParsedPerson, type ParseResult, type RoomTypeCode } from "./types";

const CAPACITY: Record<RoomTypeCode, number> = { single: 1, double: 2, twin: 2, triple: 3, quad: 4, other: 6 };
const CIV_ONLY = /^(Mr|Mme|Mlle|Mrs|Ms|M\.|Miss|Monsieur|Madame|Mademoiselle)\.?$/i;
const SKIP_LINE = /^(total|sous[- ]total|soit un total|l[ée]gende|synth[eè]se|page\s*:?\s*\d)/i;

/** Fusionne une cellule « Mr » isolée avec la cellule suivante (PDF mis en colonnes). */
function joinCells(cells: string[]): string {
  const out: string[] = [];
  for (let i = 0; i < cells.length; i++) {
    if (CIV_ONLY.test(cells[i]) && i + 1 < cells.length) {
      out.push(`${cells[i]} ${cells[i + 1]}`);
      i++;
    } else out.push(cells[i]);
  }
  return out.filter(Boolean).join(" | ");
}

function bestTable(doc: ExtractedDoc, warnings: string[]) {
  const tables = [...doc.tables];
  if (doc.pdfLines?.length) {
    const t = pdfTable(doc.pdfLines);
    if (t) tables.push(t);
  }
  let best: ReturnType<typeof readTable> = null;
  for (const t of tables) {
    const w: string[] = [];
    const r = readTable(t, w);
    if (r && r.people.length && (!best || r.people.length > best.people.length || r.header.score > best.header.score)) {
      best = r;
      warnings.splice(0, warnings.length, ...w);
    }
  }
  return best;
}

function declaredTotalOf(doc: ExtractedDoc): number | null {
  let declared: number | null = null;
  for (const r of doc.rows) {
    const n = declaredPeopleCount(r.cells.join(" "));
    if (n != null) declared = Math.max(declared ?? 0, n);
  }
  return declared;
}

/* ------------------------------------------------------------------ */
/* Rooming list                                                        */
/* ------------------------------------------------------------------ */

export function parseRooming(doc: ExtractedDoc): ParseResult {
  const warnings: string[] = [];
  const declaredTotal = declaredTotalOf(doc);

  // 1) Fichiers tableurs avec en-têtes (une ligne par voyageur).
  if (doc.format === "xlsx" || doc.format === "csv") {
    const t = bestTable(doc, warnings);
    if (t && t.people.length) {
      const people = groupTabularRooms(t.people, warnings);
      return finish("rooming", people, warnings, { declaredTotal });
    }
  }

  // 2) Lecture ligne à ligne : sections « Single / Double / Twin » puis une ligne par chambre.
  const people: ParsedPerson[] = [];
  let section: RoomTypeCode | null = null;
  let roomN = 0;
  let lastRoom: ParsedPerson[] = [];
  for (const row of doc.rows) {
    const text = joinCells(row.cells);
    const plain = cleanSpaces(row.cells.join(" "));
    if (!plain) continue;
    if (SKIP_LINE.test(plain) || /\bau total\b/i.test(plain)) {
      lastRoom = [];
      continue;
    }
    const found = findPeopleInText(text);

    if (found.length === 0) {
      // Tour leader seul (« 003 | TL »)
      const noNum = row.cells.filter((c) => !/^\d{1,4}[.)]?$/.test(c));
      if (noNum.length && noNum.length <= 2 && isTourLeaderOnly(noNum[0])) {
        roomN++;
        const p = emptyPerson();
        p.isTourLeader = true;
        p.roomRef = `r${roomN}`;
        p.roomType = section ?? "single";
        p.departureCity = findDeparture(text);
        people.push(p);
        lastRoom = [p];
        continue;
      }
      // Dates de naissance sur la ligne suivante : « (09/02/1953) »
      if (lastRoom.length && row.cells.every((c) => /^\(?\s*\d{1,2}[/.]\d{1,2}[/.]\d{2,4}\s*\)?$/.test(c))) {
        const missing = lastRoom.filter((p) => !p.birthDate);
        row.cells.forEach((c, i) => {
          const target = missing[missing.length - row.cells.length + i] ?? missing[i];
          if (target) target.birthDate = normDate(c.replace(/[()]/g, ""), "birth");
        });
        continue;
      }
      // Suite d'un nom coupé sur deux lignes
      if (lastRoom.length && /^[\p{L}' -]{2,40}$/u.test(plain) && !detectRoomType(plain)) {
        const last = lastRoom[lastRoom.length - 1];
        if (!last.firstName) {
          last.firstName = plain.toUpperCase();
          continue;
        }
      }
      // En-tête de section
      if (plain.length <= 70) {
        const t = detectRoomType(plain);
        if (t === "ambiguous") section = null;
        else if (t) section = t;
      }
      lastRoom = [];
      continue;
    }

    // Ligne de chambre
    roomN++;
    const ref = `r${roomN}`;
    const dep = findDeparture(text);
    const otherCells = row.cells.filter((c) => findPeopleInText(c).length === 0);
    const inline = detectRoomType(otherCells.join(" "));
    let type: RoomTypeCode = inline && inline !== "ambiguous" ? inline : section ?? roomTypeFromCount(found.length);
    if (found.length > CAPACITY[type]) {
      warnings.push(
        `Chambre ${roomN} (${found.map((p) => p.lastName).join(", ")}) : ${found.length} personnes en « ${type} », type ajusté.`,
      );
      type = roomTypeFromCount(found.length);
    }
    for (const p of found) {
      p.roomRef = ref;
      p.roomType = type;
      p.departureCity ??= dep;
      people.push(p);
    }
    lastRoom = found;
  }

  if (people.length === 0) {
    // Dernier recours : un tableau avec en-têtes (docx / PDF en colonnes)
    const t = bestTable(doc, warnings);
    if (t?.people.length) return finish("rooming", groupTabularRooms(t.people, warnings), warnings, { declaredTotal });
  }
  return finish("rooming", people, warnings, { declaredTotal });
}

/** Regroupe en chambres les voyageurs lus depuis un tableau (n° de chambre ou type + ordre). */
function groupTabularRooms(people: ParsedPerson[], warnings: string[]): ParsedPerson[] {
  const anyRef = people.some((p) => p.roomRef);
  let n = 0;
  let prev: ParsedPerson | null = null;
  let countInRoom = 0;
  for (const p of people) {
    const type = p.roomType ?? prev?.roomType ?? null;
    const sameAsPrev =
      prev &&
      ((anyRef && !p.roomRef && prev.roomRef) ||
        (!anyRef && type && p.roomType === prev.roomType && countInRoom < CAPACITY[type]));
    if (p.roomRef && prev && p.roomRef === prev.roomRef) {
      countInRoom++;
    } else if (sameAsPrev) {
      p.roomRef = prev!.roomRef;
      p.roomType ??= prev!.roomType;
      countInRoom++;
    } else {
      n++;
      p.roomRef = p.roomRef ?? (type ? `g${n}` : null);
      countInRoom = 1;
    }
    prev = p;
  }
  // Type déduit du nombre d'occupants quand il manque
  const counts = new Map<string, number>();
  for (const p of people) if (p.roomRef) counts.set(p.roomRef, (counts.get(p.roomRef) ?? 0) + 1);
  for (const p of people) if (p.roomRef && !p.roomType) p.roomType = roomTypeFromCount(counts.get(p.roomRef)!);
  if (people.some((p) => !p.roomRef)) warnings.push("Certaines personnes n'ont pas de chambre identifiable dans le fichier.");
  return people;
}

/* ------------------------------------------------------------------ */
/* APIS                                                                 */
/* ------------------------------------------------------------------ */

export function parseApis(doc: ExtractedDoc): ParseResult {
  const warnings: string[] = [];
  const t = bestTable(doc, warnings);
  if (t?.people.length) return finish("apis", t.people, warnings, { declaredTotal: declaredTotalOf(doc) });
  // Pas de tableau reconnu : on récupère au moins les noms.
  const people = doc.rows.flatMap((r) => findPeopleInText(joinCells(r.cells)));
  if (people.length) warnings.push("Colonnes non reconnues : seuls les noms ont été lus. Utilisez la lecture IA pour les pièces d'identité.");
  return finish("apis", people, warnings, { declaredTotal: declaredTotalOf(doc) });
}

/* ------------------------------------------------------------------ */
/* Excursion                                                            */
/* ------------------------------------------------------------------ */

export function parseExcursion(doc: ExtractedDoc): ParseResult {
  const warnings: string[] = [];
  const excursionName =
    doc.rows
      .flatMap((r) => r.cells)
      .find((t) => /excursion|prestation|visite|activit[ée]/i.test(t) && t.length < 140)
      ?.replace(/^.*?(prestation\s*(exc\s*-\s*)?|excursion\s*)/i, "")
      .replace(/\s*MAJ\s*:.*$/i, "")
      .replace(/["«»]/g, "")
      .trim() || null;

  const t = bestTable(doc, warnings);
  let people: ParsedPerson[] = t?.people ?? [];
  if (!people.length) {
    for (const r of doc.rows) {
      const text = joinCells(r.cells);
      if (SKIP_LINE.test(text)) continue;
      const found = findPeopleInText(text);
      if (found.length) people.push(...found);
      else if (isTourLeaderOnly(r.cells.filter((c) => !/^\d+$/.test(c)).join(" "))) {
        const p = emptyPerson();
        p.isTourLeader = true;
        people.push(p);
      }
    }
  }
  // Sur une liste d'excursion, la « ville » est celle du client, pas un départ.
  people = people.map((p) => ({ ...p, departureCity: null, roomRef: null, roomType: null }));
  return finish("excursion", people, warnings, { excursionName, declaredTotal: declaredTotalOf(doc) });
}

/* ------------------------------------------------------------------ */

function finish(
  kind: ParseResult["kind"],
  people: ParsedPerson[],
  warnings: string[],
  meta: ParseResult["meta"],
): ParseResult {
  const seen = new Map<string, number>();
  for (const p of people) {
    if (!p.lastName && !p.firstName) continue;
    const k = matchKey(p.lastName, p.firstName);
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  for (const [k, n] of seen) if (n > 1) warnings.push(`« ${k} » apparaît ${n} fois dans le fichier.`);
  const counted = people.filter((p) => !p.isTourLeader).length;
  const withTl = people.length;
  if (meta.declaredTotal != null && meta.declaredTotal !== counted && meta.declaredTotal !== withTl) {
    warnings.push(`Le document annonce ${meta.declaredTotal} personnes, ${withTl} ont été lues : vérifiez l'aperçu.`);
  }
  return { kind, method: "parser", people, warnings, meta };
}
