/**
 * Normalisation des valeurs extraites des documents des agences :
 * civilités, noms, dates, genres, nationalités, pièces d'identité.
 * Module pur (aucune dépendance serveur) : testable et utilisable côté client.
 */

export type Civility = "Mr" | "Mme" | "Mlle" | "Enf";
export type Gender = "H" | "F";

/* ------------------------------------------------------------------ */
/* Texte                                                               */
/* ------------------------------------------------------------------ */

export function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function cleanSpaces(s: string | null | undefined): string {
  return (s ?? "").replace(/[   \t\r\n]+/g, " ").replace(/\s{2,}/g, " ").trim();
}

/** Version comparable d'un libellé : sans accents, minuscules, ponctuation réduite. */
export function normLabel(s: string): string {
  return stripAccents(cleanSpaces(s))
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^a-z0-9'/°]+/g, " ")
    .trim();
}

/* ------------------------------------------------------------------ */
/* Civilités                                                            */
/* ------------------------------------------------------------------ */

const CIVILITY_MAP: Record<string, Civility> = {
  mr: "Mr",
  "m.": "Mr",
  mon: "Mr",
  monsieur: "Mr",
  mister: "Mr",
  mme: "Mme",
  "mme.": "Mme",
  mrs: "Mme",
  ms: "Mme",
  madame: "Mme",
  mlle: "Mlle",
  miss: "Mlle",
  mademoiselle: "Mlle",
  enf: "Enf",
  chd: "Enf",
  mstr: "Enf",
  enfant: "Enf",
};

/** Civilités reconnues dans un texte libre (le « M » seul est volontairement exclu : trop ambigu). */
export const CIVILITY_PATTERN =
  "(?:Monsieur|Madame|Mademoiselle|Mister|Mme\\.?|Mlle\\.?|Mrs\\.?|Mr\\.?|Ms\\.?|Miss|M\\.|Enf\\.?|CHD|Mstr)";

export function normCivility(raw: string | null | undefined): Civility | null {
  if (!raw) return null;
  const k = stripAccents(raw).toLowerCase().replace(/\s+/g, "");
  if (k === "m." || k === "m") return "Mr";
  return CIVILITY_MAP[k.replace(/\.$/, "")] ?? null;
}

export function genderFromCivility(c: Civility | null | undefined): Gender | null {
  if (c === "Mr") return "H";
  if (c === "Mme" || c === "Mlle") return "F";
  return null;
}

export function civilityFromGender(g: Gender | null | undefined): Civility | null {
  if (g === "H") return "Mr";
  if (g === "F") return "Mme";
  return null;
}

/* ------------------------------------------------------------------ */
/* Genre                                                                */
/* ------------------------------------------------------------------ */

export function normGender(raw: string | null | undefined): Gender | null {
  if (!raw) return null;
  const k = normLabel(raw);
  if (["h", "m", "homme", "masculin", "male", "man", "mr", "monsieur"].includes(k)) return "H";
  if (["f", "femme", "feminin", "female", "woman", "w", "mme", "madame", "mlle"].includes(k)) return "F";
  return null;
}

/* ------------------------------------------------------------------ */
/* Noms                                                                 */
/* ------------------------------------------------------------------ */

const PARTICLES = new Set([
  "LE", "LA", "LES", "DE", "DU", "DES", "D'", "D", "DA", "DI", "DO", "DOS", "DAS", "DEL", "DELLA", "VAN", "VON",
  "DER", "DEN", "TEN", "TER", "MAC", "MC", "ST", "STE", "SAINT", "SAINTE", "BEN", "EL", "AL", "ABOU", "AIT", "L'",
]);

function isUpperWord(w: string): boolean {
  const letters = w.replace(/[^\p{L}]/gu, "");
  return letters.length > 0 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
}

/** Mise en forme homogène d'un nom de famille (majuscules) ou d'un prénom (tel quel en majuscules). */
export function upperName(s: string | null | undefined): string {
  return cleanSpaces(s).toUpperCase();
}

/**
 * Sépare « NOM Prénom » en nom / prénom.
 * - Casse mixte (« LE BIHAN Francine ») : les mots en majuscules forment le nom.
 * - Tout en majuscules (« LE BAHER JEANNINE ») : premier mot (plus ses particules) = nom.
 */
export function splitFullName(raw: string): { lastName: string; firstName: string } {
  const words = cleanSpaces(raw)
    .replace(/\s*-\s*/g, "-")
    .split(" ")
    .filter(Boolean);
  if (words.length === 0) return { lastName: "", firstName: "" };
  if (words.length === 1) return { lastName: words[0].toUpperCase(), firstName: "" };

  const hasLower = words.some((w) => !isUpperWord(w));
  if (hasLower) {
    const last: string[] = [];
    const first: string[] = [];
    let i = 0;
    // Les mots en majuscules en tête forment le nom ; le reste est le prénom.
    while (i < words.length && isUpperWord(words[i])) last.push(words[i++]);
    while (i < words.length) first.push(words[i++]);
    if (last.length === 0) {
      // « Prénom NOM » : nom en fin de chaîne
      const tail: string[] = [];
      while (first.length > 1 && isUpperWord(first[first.length - 1])) tail.unshift(first.pop()!);
      if (tail.length) return { lastName: tail.join(" "), firstName: first.join(" ") };
      return { lastName: words[0].toUpperCase(), firstName: words.slice(1).join(" ") };
    }
    if (first.length === 0) return splitFullName(last.join(" ").toUpperCase());
    return { lastName: last.join(" "), firstName: first.join(" ") };
  }

  let n = 1;
  while (n < words.length - 1 && PARTICLES.has(words[n - 1].toUpperCase().replace(/'$/, "'"))) n++;
  // « D'ARTAGNAN » est un seul mot ; « LE MEN » prend deux mots.
  return { lastName: words.slice(0, n).join(" "), firstName: words.slice(n).join(" ") };
}

/** Mots normalisés d'un nom (sans accents, tirets et apostrophes comme séparateurs). */
export function nameTokens(...parts: (string | null | undefined)[]): string[] {
  return stripAccents(parts.filter(Boolean).join(" "))
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .split(" ")
    .filter((t) => t.length > 0);
}

/** Clé de rapprochement : mots du nom et du prénom triés. « BROCHER Jean-Jacques » = « BROCHER JEAN JACQUES ». */
export function matchKey(lastName: string, firstName: string): string {
  return nameTokens(lastName, firstName).sort().join(" ");
}

/* ------------------------------------------------------------------ */
/* Dates                                                                */
/* ------------------------------------------------------------------ */

const MONTHS: Record<string, number> = {
  janvier: 1, jan: 1, janv: 1, january: 1,
  fevrier: 2, fev: 2, fevr: 2, february: 2, feb: 2,
  mars: 3, mar: 3, march: 3,
  avril: 4, avr: 4, april: 4, apr: 4,
  mai: 5, may: 5,
  juin: 6, june: 6, jun: 6,
  juillet: 7, juil: 7, july: 7, jul: 7,
  aout: 8, august: 8, aug: 8,
  septembre: 9, sept: 9, sep: 9, september: 9,
  octobre: 10, oct: 10, october: 10,
  novembre: 11, nov: 11, november: 11,
  decembre: 12, dec: 12, december: 12,
};

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function iso(y: number, m: number, d: number): string | null {
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

export type DateKind = "birth" | "document" | "any";

function expandYear(y: number, kind: DateKind): number {
  if (y >= 100) return y;
  const nowYY = new Date().getFullYear() % 100;
  if (kind === "birth") return y > nowYY ? 1900 + y : 2000 + y;
  return 2000 + y;
}

/** Convertit une date (texte FR, ISO, numéro de série Excel, objet Date) en AAAA-MM-JJ. */
export function normDate(raw: unknown, kind: DateKind = "any"): string | null {
  if (raw == null || raw === "") return null;
  if (raw instanceof Date) {
    if (isNaN(raw.getTime())) return null;
    return iso(raw.getUTCFullYear(), raw.getUTCMonth() + 1, raw.getUTCDate());
  }
  if (typeof raw === "number") {
    // Numéro de série Excel (jours depuis 1899-12-30)
    if (raw > 1000 && raw < 80000) {
      const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(raw) * 86400000);
      return normDate(dt, kind);
    }
    return null;
  }
  const s = cleanSpaces(String(raw));
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{2,4})/);
  if (m) return iso(expandYear(+m[3], kind), +m[2], +m[1]);
  m = stripAccents(s.toLowerCase()).match(/(\d{1,2})(?:er)?\s+([a-z]+)\.?\s+(\d{2,4})/);
  if (m && MONTHS[m[2]]) return iso(expandYear(+m[3], kind), MONTHS[m[2]], +m[1]);
  if (/^\d{5}(\.\d+)?$/.test(s)) return normDate(Number(s), kind);
  return null;
}

/** AAAA-MM-JJ → JJ/MM/AAAA */
export function frDate(isoDate: string | null | undefined): string {
  if (!isoDate) return "";
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : isoDate;
}

export const DATE_RE = /\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/;

/* ------------------------------------------------------------------ */
/* Nationalités                                                         */
/* ------------------------------------------------------------------ */

const NATIONALITIES: Record<string, string> = {
  fr: "FR", fra: "FR", france: "FR", francaise: "FR", francais: "FR", french: "FR",
  be: "BE", bel: "BE", belgique: "BE", belge: "BE", belgian: "BE",
  ch: "CH", che: "CH", suisse: "CH", swiss: "CH",
  lu: "LU", lux: "LU", luxembourg: "LU", luxembourgeoise: "LU", luxembourgeois: "LU",
  de: "DE", deu: "DE", allemagne: "DE", allemande: "DE", allemand: "DE", german: "DE",
  it: "IT", ita: "IT", italie: "IT", italienne: "IT", italien: "IT", italian: "IT",
  es: "ES", esp: "ES", espagne: "ES", espagnole: "ES", espagnol: "ES", spanish: "ES",
  pt: "PT", prt: "PT", portugal: "PT", portugaise: "PT", portugais: "PT", portuguese: "PT",
  gb: "GB", gbr: "GB", uk: "GB", "royaume uni": "GB", britannique: "GB", british: "GB", anglaise: "GB", anglais: "GB",
  ie: "IE", irl: "IE", irlande: "IE", irlandaise: "IE", irlandais: "IE",
  nl: "NL", nld: "NL", "pays bas": "NL", neerlandaise: "NL", neerlandais: "NL", hollandaise: "NL", hollandais: "NL", dutch: "NL",
  us: "US", usa: "US", "etats unis": "US", americaine: "US", americain: "US", american: "US",
  ca: "CA", can: "CA", canada: "CA", canadienne: "CA", canadien: "CA", canadian: "CA",
  ma: "MA", mar: "MA", maroc: "MA", marocaine: "MA", marocain: "MA",
  dz: "DZ", dza: "DZ", algerie: "DZ", algerienne: "DZ", algerien: "DZ",
  tn: "TN", tun: "TN", tunisie: "TN", tunisienne: "TN", tunisien: "TN",
  pl: "PL", pol: "PL", pologne: "PL", polonaise: "PL", polonais: "PL",
  ro: "RO", rou: "RO", roumanie: "RO", roumaine: "RO", roumain: "RO",
  at: "AT", aut: "AT", autriche: "AT", autrichienne: "AT", autrichien: "AT",
  mc: "MC", mco: "MC", monaco: "MC", monegasque: "MC",
};

export function normNationality(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const k = normLabel(raw).replace(/'/g, " ").trim();
  if (!k) return null;
  return NATIONALITIES[k] ?? (k.length <= 3 ? k.toUpperCase() : cleanSpaces(raw).toUpperCase());
}

/* ------------------------------------------------------------------ */
/* Pièces d'identité                                                    */
/* ------------------------------------------------------------------ */

export function normDocType(raw: string | null | undefined): "P" | "I" | null {
  if (!raw) return null;
  const k = normLabel(raw);
  if (/^(p|pp|ppt|pass|passeport|passport)$/.test(k) || k.startsWith("passe") || k.startsWith("passp")) return "P";
  if (/^(i|id|ci|cni|carte|idcard)$/.test(k) || k.includes("identite") || k.includes("cni")) return "I";
  return null;
}

/** « P 19IA21212 » → { type: "P", number: "19IA21212" } */
export function splitDocField(raw: string | null | undefined): { type: "P" | "I" | null; number: string | null } {
  const s = cleanSpaces(raw);
  if (!s) return { type: null, number: null };
  const m = s.match(/^(P|PP|PPT|PASS(?:EPORT)?|I|ID|CI|CNI)\s*[:\-]?\s+([A-Z0-9][A-Z0-9 ]{4,})$/i);
  if (m) return { type: normDocType(m[1]), number: m[2].replace(/\s+/g, "").toUpperCase() };
  // Passeport français (2 chiffres, 2 lettres, 5 chiffres) collé à la lettre du type : « P19IA21212 »
  const fr = s.replace(/\s+/g, "").match(/^([PI])(\d{2}[A-Z]{2}\d{5})$/i);
  if (fr) return { type: normDocType(fr[1]), number: fr[2].toUpperCase() };
  return { type: null, number: s.replace(/\s+/g, "").toUpperCase() };
}

/* ------------------------------------------------------------------ */
/* Villes de départ / statut de vente                                   */
/* ------------------------------------------------------------------ */

export function normCity(raw: string | null | undefined): string | null {
  const s = cleanSpaces(raw)
    .replace(/^(d[ée]part|depart|ville de d[ée]part|a[ée]roport)\s*[:\-]?\s*/i, "")
    .trim();
  return s ? s.toUpperCase() : null;
}

export function normSaleStatus(raw: string | null | undefined): "confirmed" | "request" | "option" | null {
  if (!raw) return null;
  const k = normLabel(raw);
  if (k.startsWith("conf") || k === "ok" || k === "ferme") return "confirmed";
  if (k.startsWith("req") || k.startsWith("dem") || k === "rq") return "request";
  if (k.startsWith("opt")) return "option";
  return null;
}
