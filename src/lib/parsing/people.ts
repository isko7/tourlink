import {
  CIVILITY_PATTERN,
  cleanSpaces,
  genderFromCivility,
  normCity,
  normCivility,
  normDate,
  splitFullName,
} from "./normalize";
import { emptyPerson, type ParsedPerson, type RoomTypeCode } from "./types";

// Civilité précédée d'un début de texte ou de n'importe quel signe (bords de tableau lus par l'OCR : « [Mme »).
const CIV_RE = new RegExp(`(?:^|[^\\p{L}\\p{N}])(${CIVILITY_PATTERN})(?=[\\s|]|$)`, "gu");
const TL_RE = /\(?\s*\b(tour[\s-]*leader|accompagnat(?:eur|rice)|guide accompagnateur|TL)\b\s*\)?/i;
const DEPARTURE_RE = /\bd[ée]part\s*(?:de|:)?\s*:?\s*([A-ZÀ-Ü][A-Za-zÀ-ÿ' -]{1,40}?)(?=\s*(?:[|,;)]|$|\s{2,}|\s+(?:et|avec)\s))/i;

/** Civilité + nom (lecture d'un texte du type « Mr LE MEN HENRI, Mme LE BAHER JEANNINE »). */
export function findPeopleInText(text: string): ParsedPerson[] {
  const s = ` ${text} `;
  const matches = [...s.matchAll(CIV_RE)];
  const people: ParsedPerson[] = [];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const civStart = m.index! + m[0].indexOf(m[1]);
    const start = civStart + m[1].length;
    const end = i + 1 < matches.length ? matches[i + 1].index! + 1 : s.length;
    let chunk = s.slice(start, end);
    const p = emptyPerson();
    p.civility = normCivility(m[1]);
    p.gender = genderFromCivility(p.civility);

    // Date de naissance entre parenthèses : « (16/09/1952) »
    const bd = chunk.match(/\(\s*(\d{1,2}[/.]\d{1,2}[/.]\d{2,4})\s*\)/);
    if (bd) {
      p.birthDate = normDate(bd[1], "birth");
      chunk = chunk.replace(bd[0], " ");
    }
    if (TL_RE.test(chunk)) {
      p.isTourLeader = true;
      chunk = chunk.replace(TL_RE, " ");
    }
    const dep = chunk.match(DEPARTURE_RE);
    if (dep) {
      p.departureCity = normCity(dep[1]);
      chunk = chunk.replace(dep[0], " ");
    }
    // Le nom s'arrête au premier séparateur de bloc (cellule suivante, « et », « avec », « + »...).
    chunk = chunk.replace(/^[\s|]+/, "");
    chunk = chunk.split(/\s*\|\s*|\s*[,;+&]\s*|\s+(?:et|avec|and|\/)\s+/i)[0];
    chunk = chunk
      .replace(/\*+/g, " ")
      .replace(/\([^)]*\)/g, " ")
      .replace(/[^\p{L}\s'’-]/gu, " ")
      .replace(/\s-\s/g, " ");
    chunk = cleanSpaces(chunk).replace(/^[-'’]+|[-'’]+$/g, "");
    if (!chunk || !/\p{L}{2}/u.test(chunk)) {
      if (p.isTourLeader) people.push(p);
      continue;
    }
    const { lastName, firstName } = splitFullName(chunk);
    p.lastName = lastName.toUpperCase();
    p.firstName = firstName.toUpperCase();
    people.push(p);
  }
  return people;
}

/** Détecte une ville de départ dans une ligne (« Départ NANTES »). */
export function findDeparture(text: string): string | null {
  const m = text.match(DEPARTURE_RE);
  return m ? normCity(m[1]) : null;
}

/** Ligne qui désigne uniquement le tour leader (« TL », « Tour Leader »). */
export function isTourLeaderOnly(text: string): boolean {
  const t = cleanSpaces(text.replace(/^\d+[.)]?\s*/, ""));
  return /^(TL|T\.L\.|tour[\s-]*leader|accompagnat(eur|rice))$/i.test(t);
}

/** Type de chambre évoqué dans un libellé, ou null (ou "ambiguous" si plusieurs types). */
export function detectRoomType(text: string): RoomTypeCode | "ambiguous" | null {
  const t = cleanSpaces(text).toLowerCase();
  const found = new Set<RoomTypeCode>();
  if (/\b(single|sgl|individuel+e?s?|indiv|simple|chambre seule|einzelzimmer)/.test(t)) found.add("single");
  if (/\b(twin|twn|2\s*lits|deux lits|lits jumeaux|lits s[ée]par[ée]s)/.test(t)) found.add("twin");
  if (/\b(double|dbl|grand lit|lit double|lit matrimonial|doppelzimmer)/.test(t) && !found.has("twin")) found.add("double");
  if (/\b(triple|tpl|trpl|3\s*lits|trois lits)/.test(t)) found.add("triple");
  if (/\b(quadruple|quad|4\s*lits|quatre lits)/.test(t)) found.add("quad");
  if (found.size === 0) return null;
  if (found.size > 1) return "ambiguous";
  return [...found][0];
}

export function roomTypeFromCount(n: number): RoomTypeCode {
  if (n <= 1) return "single";
  if (n === 2) return "double";
  if (n === 3) return "triple";
  if (n === 4) return "quad";
  return "other";
}

/** Nombre de personnes annoncé dans une ligne de total (« 6 personne(s) au total », « 5 Chambres pour 9 personnes »). */
export function declaredPeopleCount(text: string): number | null {
  const t = text.toLowerCase();
  if (!/(total|soit)/.test(t)) return null;
  const m = [...t.matchAll(/(\d+)\s*(?:personnes?|personne\(s\)|pax|participants?|voyageurs?|passagers?)/g)];
  if (!m.length) {
    const eq = t.match(/total\s*pax\s*[=:]\s*(\d+)/);
    return eq ? Number(eq[1]) : null;
  }
  return Math.max(...m.map((x) => Number(x[1])));
}
