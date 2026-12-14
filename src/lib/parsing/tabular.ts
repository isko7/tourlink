import {
  civilityFromGender,
  cleanSpaces,
  genderFromCivility,
  normCity,
  normCivility,
  normDate,
  normDocType,
  normGender,
  normLabel,
  normNationality,
  normSaleStatus,
  DATE_RE,
  splitDocField,
  splitFullName,
  upperName,
} from "./normalize";
import { detectRoomType, findPeopleInText } from "./people";
import { pdfLineSegments } from "./extract";
import { emptyPerson, type ParsedPerson, type PdfLine } from "./types";

export type Field =
  | "civility"
  | "lastName"
  | "firstName"
  | "fullName"
  | "maidenName"
  | "gender"
  | "birthDate"
  | "birthPlace"
  | "nationality"
  | "docType"
  | "docNumber"
  | "passportNumber"
  | "idCardNumber"
  | "docIssueDate"
  | "docExpiryDate"
  | "docIssuePlace"
  | "departureCity"
  | "saleStatus"
  | "roomNumber"
  | "roomType"
  | "tourLeader";

/**
 * Synonymes d'en-têtes, testés dans l'ordre (les plus spécifiques d'abord).
 * Un libellé est comparé après normalisation (minuscules, sans accents).
 */
const HEADER_RULES: [Field, RegExp][] = [
  ["maidenName", /^(nom\s*(de\s*)?(jf|jeune fille|naissance)|nom ?jf|maiden( name)?|nee|nom d'usage)$/],
  ["birthPlace", /^(lieu (de )?naissance|lieu nais+|ne a|place of birth|birth ?place|ville (de )?naissance)$/],
  ["birthDate", /^(date (de )?naissance|dt naiss?|date naiss?|ne le|naissance|dob|date of birth|birth ?date|ddn)$/],
  ["docIssuePlace", /^(lieu (d')?(emission|delivrance)|delivre a|lieu delivr\w*|a|issued at|place of issue)$/],
  ["docIssueDate", /^(date (d')?(emission|delivrance)|dt ?pass|dt emission|delivre le|date delivr\w*|issue date|date of issue|emis le)$/],
  ["docExpiryDate", /^(date (d')?expiration|dt ?exp|expiration|date exp\w*|expire le|expiry( date)?|date of expiry|validite|valable jusqu'au)$/],
  ["passportNumber", /^(n° ?passeport|no ?passeport|num(ero)? (de )?passeport|passeport|passport( n(o|°|umber))?|n° ?pp|n° ?ppt)$/],
  ["idCardNumber", /^(n° ?cni|no ?cni|num(ero)? (de )?cni|cni|carte d'identite|n° carte)$/],
  ["docType", /^(id\/pass|type (de )?(piece|document|doc)|type piece|doc type|document type|piece|type id)$/],
  ["docNumber", /^(num(ero)? ?id|n° ?(id|piece|document|doc)|piece d'identite|n° cni ou ppt|n° ppt ou cni|document( number)?|numero (du )?document|id number)$/],
  ["nationality", /^(nationalite|nationality|nat|pays)$/],
  ["gender", /^(genre|sexe|sex|gender|h\/f|m\/f)$/],
  ["civility", /^(civ|civilite|titre|title|m\.? ?mme|mr\/mme|qualite)$/],
  ["firstName", /^(prenom( pax)?|prenoms|first ?name|given ?names?|forename)$/],
  ["lastName", /^(nom( pax)?|nom de famille|last ?name|surname|family name)$/],
  ["fullName", /^(nom (et )?prenom|nom prenom|nom des participants|participants?|passagers?|voyageurs?|name|full ?name|client)$/],
  ["departureCity", /^(depart|ville (de )?depart|aeroport( de depart)?|departure|lieu de depart|plateforme)$/],
  ["saleStatus", /^(statut|etat|etat (de la )?vente|status)$/],
  ["roomNumber", /^(n° ?(de )?chambre|chambre n°|num(ero)? chambre|room( n(o|°|umber))?|ch)$/],
  ["roomType", /^(type( de)? chambre|chambre|type|room ?type|categorie)$/],
  ["tourLeader", /^(tl|tour leader|accompagnateur)$/],
];

/** Libellés de référence pour reconnaître un en-tête mal orthographié (OCR : « EXPIRATON », « NATIONAUTÉ »). */
const FUZZY_LABELS: [Field, string][] = [
  ["maidenName", "nom de jeune fille"],
  ["birthPlace", "lieu de naissance"],
  ["birthDate", "date de naissance"],
  ["birthDate", "naissance"],
  ["docIssueDate", "date d'emission"],
  ["docIssueDate", "date de delivrance"],
  ["docIssueDate", "delivre le"],
  ["docExpiryDate", "date d'expiration"],
  ["docExpiryDate", "expiration"],
  ["passportNumber", "n° passeport"],
  ["passportNumber", "passeport"],
  ["docNumber", "piece d'identite"],
  ["nationality", "nationalite"],
  ["firstName", "prenom"],
  ["civility", "civilite"],
  ["gender", "sexe"],
  ["fullName", "nom des participants"],
];

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

export function headerField(label: string): Field | null {
  const k = normLabel(label).replace(/\s*:\s*$/, "");
  if (!k || k.length > 40) return null;
  for (const [field, re] of HEADER_RULES) if (re.test(k)) return field;
  if (/^piece\b/.test(k)) return "docNumber";
  // Tolérance aux fautes de lecture (OCR) : au moins 80 % de caractères identiques.
  if (k.length >= 5) {
    let best: [Field, number] | null = null;
    for (const [field, ref] of FUZZY_LABELS) {
      const score = 1 - levenshtein(k, ref) / Math.max(k.length, ref.length);
      if (score >= 0.8 && (!best || score > best[1])) best = [field, score];
    }
    if (best) return best[0];
  }
  return null;
}

export interface HeaderMatch {
  rowIndex: number;
  columns: Map<number, Field>;
  score: number;
}

/** Cherche la ligne d'en-tête la plus probable dans les premières lignes d'un tableau. */
export function findHeader(table: string[][], maxRows = 25): HeaderMatch | null {
  let best: HeaderMatch | null = null;
  for (let r = 0; r < Math.min(table.length, maxRows); r++) {
    const columns = new Map<number, Field>();
    const used = new Set<Field>();
    table[r].forEach((cell, c) => {
      const f = headerField(cell);
      if (f && !used.has(f)) {
        columns.set(c, f);
        used.add(f);
      }
    });
    const hasName = used.has("lastName") || used.has("fullName");
    if (!hasName) continue;
    const score = used.size;
    if (score >= 2 && (!best || score > best.score)) best = { rowIndex: r, columns, score };
  }
  return best;
}

/** Convertit une ligne de tableau en voyageur à partir de la correspondance des colonnes. */
const TO_DIGIT: Record<string, string> = { O: "0", Q: "0", D: "0", I: "1", L: "1", Z: "2", S: "5", B: "8", G: "6" };
const TO_LETTER: Record<string, string> = { "0": "O", "1": "I", "2": "Z", "5": "S", "8": "B", "6": "G" };

/**
 * Passeport français : 2 chiffres, 2 lettres, 5 chiffres (ex. 19IA21212).
 * Corrige les confusions typiques de l'OCR (Z/2, O/0, S/5…) quand le résultat respecte ce format.
 */
export function fixFrenchPassport(num: string): string {
  if (num.length !== 9 || /^\d{2}[A-Z]{2}\d{5}$/.test(num)) return num;
  const fixed = num
    .split("")
    .map((ch, i) => (i < 2 || i > 3 ? TO_DIGIT[ch] ?? ch : TO_LETTER[ch] ?? ch))
    .join("");
  return /^\d{2}[A-Z]{2}\d{5}$/.test(fixed) ? fixed : num;
}

export function rowToPerson(cells: string[], columns: Map<number, Field>, warnings: string[]): ParsedPerson | null {
  const v: Partial<Record<Field, string>> = {};
  for (const [c, f] of columns) {
    const val = cleanSpaces(cells[c]);
    if (val) v[f] = val;
  }
  const p = emptyPerson();

  if (v.fullName || (!v.firstName && v.lastName && /\s/.test(v.lastName) && findPeopleInText(v.lastName).length)) {
    const raw = v.fullName ?? v.lastName!;
    const found = findPeopleInText(raw);
    if (found.length) Object.assign(p, found[0], { roomRef: null, roomType: null });
    else Object.assign(p, splitFullName(raw.replace(/\*+/g, "")));
  } else {
    p.lastName = v.lastName ?? "";
    p.firstName = v.firstName ?? "";
  }
  p.lastName = upperName(p.lastName.replace(/\*+/g, "").replace(/-\s+/g, "-"));
  p.firstName = upperName(p.firstName.replace(/\*+/g, "").replace(/-\s+/g, "-"));
  // Ignorer les lignes de totaux, sous-titres et légendes (« 1 RICHOU + 6 SIMPLON »)
  if (/^(total|sous[- ]total|soit)\b/i.test(p.lastName) || /\d/.test(p.lastName)) return null;
  if (cells.some((c) => /\b(tour[\s-]*leader|accompagnat(eur|rice))\b/i.test(c ?? ""))) p.isTourLeader = true;
  const hasName = /\p{L}{2}/u.test(`${p.lastName} ${p.firstName}`);
  if (!hasName) {
    if (!p.isTourLeader) return null;
    p.lastName = "";
    p.firstName = "";
  }

  if (v.civility) p.civility = normCivility(v.civility) ?? p.civility;
  if (v.maidenName) p.maidenName = upperName(v.maidenName);
  const g = normGender(v.gender);
  const civGender = genderFromCivility(p.civility);
  if (g && civGender && g !== civGender) {
    warnings.push(
      `${p.lastName} ${p.firstName} : genre « ${v.gender} » incohérent avec la civilité « ${p.civility} », la civilité est retenue.`,
    );
    p.gender = civGender;
  } else {
    p.gender = g ?? civGender ?? p.gender;
  }
  if (!p.civility) p.civility = civilityFromGender(p.gender);

  p.birthDate = normDate(v.birthDate, "birth") ?? p.birthDate;
  if (v.birthPlace) p.birthPlace = upperName(v.birthPlace);
  p.nationality = normNationality(v.nationality);

  // Pièce d'identité : colonnes séparées passeport / CNI, ou colonne combinée « P 19IA21212 ».
  if (v.passportNumber) {
    p.docType = "P";
    p.docNumber = v.passportNumber.replace(/\s+/g, "").toUpperCase();
  } else if (v.idCardNumber) {
    p.docType = "I";
    p.docNumber = v.idCardNumber.replace(/\s+/g, "").toUpperCase();
  }
  if (v.docNumber) {
    // Colonne « délivré le » non reconnue : la date atterrit à côté du numéro.
    const date = v.docNumber.match(DATE_RE);
    if (date) {
      v.docIssueDate ??= date[0];
      v.docNumber = cleanSpaces(v.docNumber.replace(DATE_RE, " ").replace(/\|/g, " "));
    }
    const d = splitDocField(v.docNumber);
    p.docNumber = d.number;
    p.docType = d.type ?? p.docType;
  }
  if (v.docType) {
    const d = splitDocField(v.docType);
    if (d.type && d.number && !p.docNumber) {
      p.docType = d.type;
      p.docNumber = d.number;
    } else {
      p.docType = normDocType(v.docType) ?? p.docType;
    }
  }
  if (p.docNumber) p.docNumber = fixFrenchPassport(p.docNumber);
  if (p.docNumber && !p.docType) p.docType = "P";
  p.docIssueDate = normDate(v.docIssueDate, "document");
  p.docExpiryDate = normDate(v.docExpiryDate, "document");
  if (v.docIssuePlace) p.docIssuePlace = upperName(v.docIssuePlace);
  if (v.departureCity) p.departureCity = normCity(v.departureCity);
  p.saleStatus = normSaleStatus(v.saleStatus);
  if (v.roomNumber) p.roomRef = `t${v.roomNumber}`;
  if (v.roomType) {
    const t = detectRoomType(v.roomType);
    if (t && t !== "ambiguous") p.roomType = t;
  }
  if (v.tourLeader && /^(x|oui|yes|1|tl|vrai|true)$/i.test(v.tourLeader)) p.isTourLeader = true;
  return p;
}

/** Lit tous les voyageurs d'un tableau dont l'en-tête est reconnu. */
export function readTable(table: string[][], warnings: string[]): { people: ParsedPerson[]; header: HeaderMatch } | null {
  const header = findHeader(table);
  if (!header) return null;
  const people: ParsedPerson[] = [];
  for (let r = header.rowIndex + 1; r < table.length; r++) {
    const row = table[r];
    if (!row.some((c) => c && c.trim())) continue;
    // Un second en-tête identique (tableau répété sur plusieurs pages) est ignoré.
    if (findHeader([row])) continue;
    const p = rowToPerson(row, header.columns, warnings);
    if (p) people.push(p);
  }
  return { people, header };
}

/* ------------------------------------------------------------------ */
/* Tableaux PDF : reconstruction des colonnes à partir des positions     */
/* ------------------------------------------------------------------ */

const ATOMIC = new Set<Field | null>([
  "birthDate", "docIssueDate", "docExpiryDate", "gender", "civility", "docNumber",
  "passportNumber", "idCardNumber", "docType", "nationality", "roomNumber",
]);

/**
 * Reconstruit un tableau depuis des lignes PDF positionnées :
 * - repère la bande d'en-tête (libellés de colonnes éventuellement sur plusieurs lignes),
 * - affecte chaque fragment de texte à la colonne dont il est le plus proche,
 * - regroupe en un même enregistrement les lignes qui forment une cellule sur plusieurs lignes.
 */
export function pdfTable(lines: PdfLine[]): string[][] | null {
  type Col = { x: number; label: string };
  let headerIdx = -1;
  let cols: Col[] = [];

  for (let i = 0; i < lines.length; i++) {
    const page = lines[i].page;
    // Bande de lignes proches verticalement (≤ 14 pt) : en-têtes multi-lignes.
    // Une ligne avec une date ou une civilité est une ligne de données, pas la suite de l'en-tête.
    const isData = (l: PdfLine) => {
      const t = l.items.map((it) => it.text).join(" ");
      return DATE_RE.test(t) || findPeopleInText(t).length > 0;
    };
    if (isData(lines[i])) continue;
    const band = [lines[i]];
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j];
      if (l.page !== page || lines[i].y - l.y > 14 || isData(l)) break;
      band.push(l);
    }
    // Les mots d'un même libellé sont d'abord réunis (« DATE » + « DE »), puis les libellés
    // empilés sont lus de haut en bas (« DATE DE » + « NAISSANCE »).
    const segments = band.flatMap((l) => pdfLineSegments(l)).sort((a, b) => a.x - b.x);
    const groups: Col[] = [];
    for (const seg of segments) {
      const g = groups.find((c) => Math.abs(c.x - seg.x) < 8);
      if (g) g.label += " " + seg.text;
      else groups.push({ x: seg.x, label: seg.text });
    }
    groups.sort((a, b) => a.x - b.x);
    const fields = new Set(groups.map((g) => headerField(g.label)).filter(Boolean));
    const hasName = fields.has("lastName") || fields.has("fullName");
    // En-tête de la colonne nom illisible (OCR) : la première colonne non reconnue est prise pour le nom.
    const unnamedFirst = !hasName && groups.length > 0 && headerField(groups[0].label) == null;
    if (fields.size >= 3 && (hasName || unnamedFirst)) {
      if (unnamedFirst) groups[0].label = "NOM";
      headerIdx = lines.indexOf(band[band.length - 1]);
      cols = groups;
      break;
    }
  }
  if (headerIdx < 0) return null;

  // Colonnes sans en-tête lisible (fréquent en OCR) : déduites de l'alignement des données.
  const dataLines: PdfLine[] = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    if (/^(total|sous-total)\b/i.test(lines[i].items[0]?.text ?? "")) break;
    dataLines.push(lines[i]);
  }
  const clusters: { x: number; n: number }[] = [];
  for (const x of dataLines.flatMap((l) => pdfLineSegments(l).map((seg) => seg.x)).sort((a, b) => a - b)) {
    const c = clusters.find((k) => Math.abs(k.x - x) < 10);
    if (c) c.n++;
    else clusters.push({ x, n: 1 });
  }
  const minRows = Math.max(1, Math.ceil(dataLines.length * 0.3));
  for (const c of clusters) {
    if (c.n >= minRows && !cols.some((col) => Math.abs(col.x - c.x) < 20)) cols.push({ x: c.x, label: "" });
  }
  cols.sort((a, b) => a.x - b.x);

  const header = cols.map((c) => c.label);
  const fields = header.map((h) => headerField(h));
  const nameCol = Math.max(0, fields.findIndex((f) => f === "lastName" || f === "fullName"));
  const colOf = (x: number) => {
    let best = 0;
    for (let c = 0; c < cols.length; c++) if (x >= cols[c].x - 4) best = c;
    return best;
  };

  const out: string[][] = [header];
  let cur: string[] | null = null;
  let lastY = 0;
  let lastPage = lines[headerIdx].page;
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const l = lines[i];
    const firstText = l.items[0]?.text ?? "";
    if (/^(total|sous-total)\b/i.test(firstText)) {
      if (cur) out.push(cur);
      cur = null;
      continue;
    }
    const cells: string[] = Array(cols.length).fill("");
    for (const it of l.items) {
      const c = colOf(it.x);
      cells[c] = cells[c] ? `${cells[c]} ${it.text}` : it.text;
    }
    // Répétition de l'en-tête sur une nouvelle page
    if (cells.filter((c) => headerField(c)).length >= 3) continue;
    const startsRecord =
      (!!cells[nameCol] && findPeopleInText(cells[nameCol]).length > 0) ||
      // Une colonne « une seule valeur » déjà remplie : c'est forcément une nouvelle personne.
      (!!cur && cells.some((v, c) => v && cur![c] && ATOMIC.has(fields[c]!)));
    const close = cur && l.page === lastPage && lastY - l.y < 16;
    if (cur && close && !startsRecord) {
      cells.forEach((v, c) => {
        if (v) cur![c] = cur![c] ? `${cur![c]} ${v}` : v;
      });
    } else {
      if (cur) out.push(cur);
      cur = cells;
    }
    lastY = l.y;
    lastPage = l.page;
  }
  if (cur) out.push(cur);
  labelUnknownColumns(out);
  return out;
}

const DOC_NUMBER_RE = /^(?=.*\d)[A-Z0-9]{6,14}$/;
const DATE_ONLY_RE = /^\(?\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\)?["'’.]?$/;

/** Donne un en-tête aux colonnes qui n'en ont pas, d'après leur contenu (dates, n° de pièce, sexe). */
function labelUnknownColumns(table: string[][]) {
  const header = table[0];
  const present = new Set(header.map((h) => (h ? headerField(h) : null)).filter(Boolean));
  const missingDates = (["birthDate", "docIssueDate", "docExpiryDate"] as const).filter((f) => !present.has(f));
  const DATE_LABEL = { birthDate: "DATE DE NAISSANCE", docIssueDate: "DATE D'EMISSION", docExpiryDate: "DATE D'EXPIRATION" };
  header.forEach((h, c) => {
    if (h) return;
    const values = table.slice(1).map((r) => cleanSpaces(r[c])).filter(Boolean);
    if (!values.length) return;
    const share = (re: RegExp) => values.filter((v) => re.test(v.replace(/\s+/g, ""))).length / values.length;
    if (share(DATE_ONLY_RE) >= 0.6 && missingDates.length) {
      header[c] = DATE_LABEL[missingDates.shift()!];
    } else if (share(DOC_NUMBER_RE) >= 0.6 && !present.has("docNumber") && !present.has("passportNumber")) {
      header[c] = "NUMERO ID";
      present.add("docNumber");
    } else if (share(/^[HFM]$/i) >= 0.6 && !present.has("gender")) {
      header[c] = "SEXE";
      present.add("gender");
    }
  });
}
