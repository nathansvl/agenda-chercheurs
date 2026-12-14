// Nettoyage des événements (passe 3 des tests à l'aveugle, 01/12/2026, P3-17) : entités HTML restées dans les titres
// (« Urban&#8211;Rural Space »), langue détectée sur le titre ET le résumé (un colloque hongrois portait « RO », des titres
// anglais « FR »), titres proches pour reconnaître le même événement venu de deux sources (Ritvo, Spitz, Metz, Nancy,
// « Droit animal et éthologie », « Product liability »).
// Fonctions pures, sans dépendance : utilisées à l'import (collecte/importer-json.mjs, par le dépouillement des types de Node),
// par la correction de la base (travail/corriger_base_passe3.mjs) et à l'affichage. Syntaxe TypeScript effaçable seulement.

// ---------- Entités HTML ----------

const NOMMEES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»',
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', bdquo: '„', sbquo: '‚', eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', aacute: 'á',
  agrave: 'à', acirc: 'â', auml: 'ä', ccedil: 'ç', icirc: 'î', iuml: 'ï', iacute: 'í', ocirc: 'ô', ouml: 'ö', oacute: 'ó', ucirc: 'û',
  ugrave: 'ù', uuml: 'ü', uacute: 'ú', ntilde: 'ñ', szlig: 'ß', oelig: 'œ', aelig: 'æ', Eacute: 'É', Egrave: 'È', Ecirc: 'Ê',
  Agrave: 'À', Acirc: 'Â', Ccedil: 'Ç', Ocirc: 'Ô', Ouml: 'Ö', Uuml: 'Ü', OElig: 'Œ', deg: '°', middot: '·', bull: '•', euro: '€',
  copy: '©', reg: '®', times: '×', shy: '', zwnj: '', zwj: '', thinsp: ' ', ensp: ' ', emsp: ' ',
};
/** Décode les entités HTML d'un texte (« &#8211; », « &#x2019; », « &amp; », « &amp;#39; » doublement codé).
 *  Ne touche à rien d'autre ; une entité inconnue reste telle quelle. */
export function decoderEntites(s: string): string {
  if (!s || !s.includes('&')) return s;
  let x = s;
  for (let k = 0; k < 3 && /&(#\d+|#x[0-9a-f]+|[a-z]+\d*);/i.test(x); k++) {
    const avant = x;
    x = x.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+\d*);/gi, (tout, e: string) => {
      if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : tout;
      }
      return NOMMEES[e] ?? NOMMEES[e.toLowerCase()] ?? tout;
    });
    if (x === avant) break;
  }
  return x;
}

// ---------- Langue ----------

// Mots outils et mots propres à chaque langue. Repris de tri.ts (langueDuTitre), complétés après la passe 3 :
// mots savants propres à l'anglais (« History of Science… Revisited », « Public Reason, Epistemic Deference… »), le hongrois
// (« a Magyar Közgazdaságtudományi Egyesület Éves Konferenciája » sortait « RO » à cause de l'article « a »), et « a » retiré
// du roumain (article hongrois, préposition italienne, espagnole et portugaise).
const OUTILS: Record<string, string[]> = {
  fr: ['le', 'la', 'les', 'des', 'du', 'de', 'et', 'une', 'un', 'pour', 'dans', 'sur', 'au', 'aux', 'est', 'par', 'avec', 'entre', 'quelle', 'quel',
    'journée', 'journées', 'étude', 'études', 'colloque', 'séminaire', 'rencontre', 'droit', 'histoire', 'enjeux', 'autour', 'ses', 'leurs', 'cette'],
  en: ['the', 'of', 'and', 'in', 'for', 'on', 'with', 'to', 'an', 'is', 'from', 'at', 'by', 'what', 'how', 'why', 'its', 'their', 'between', 'towards',
    'conference', 'workshop', 'lecture', 'seminar', 'symposium', 'annual', 'ethics', 'artificial', 'scientific', 'theories',
    'history', 'problem', 'research', 'studies', 'study', 'policy', 'politics', 'meeting', 'new', 'approaches', 'perspectives', 'world', 'war',
    'law', 'rights', 'human', 'reason', 'revisited', 'theory', 'knowledge', 'power', 'beyond', 'after', 'through', 'about', 'into', 'during',
    'under', 'urban', 'language', 'school', 'winter', 'summer', 'launch', 'report', 'talk', 'talks', 'series', 'day', 'days', 'learning',
    'teaching', 'showcase', 'liability', 'reading', 'political', 'making', 'understanding', 'economics', 'environmental', 'democratic',
    'spatial', 'medieval', 'management', 'analysis', 'interpretive', 'network', 'society', 'epistemic', 'deference', 'age', 'early', 'modern'],
  de: ['der', 'die', 'das', 'und', 'für', 'mit', 'von', 'im', 'zur', 'zum', 'den', 'des', 'ein', 'eine', 'auf', 'über', 'ist', 'zwischen',
    'tagung', 'vortrag', 'geschichte', 'kolloquium', 'ringvorlesung', 'workshop', 'zwischen', 'nach', 'vom', 'bei'],
  es: ['el', 'los', 'las', 'del', 'y', 'para', 'con', 'en', 'una', 'por', 'sobre', 'entre', 'su', 'sus', 'jornadas', 'presentación', 'libro', 'historia', 'de', 'la', 'lectura', 'desafíos', 'debates'],
  it: ['il', 'lo', 'gli', 'della', 'delle', 'dei', 'degli', 'e', 'per', 'con', 'una', 'nel', 'nella', 'sul', 'tra', 'fra', 'di', 'del', 'convegno', 'giornata', 'storia', 'da', 'dalle', 'sulla', 'alla', 'alle', 'dello', 'seminario'],
  pt: ['o', 'os', 'as', 'do', 'da', 'dos', 'das', 'e', 'para', 'com', 'uma', 'em', 'no', 'na', 'entre', 'sobre', 'história'],
  ro: ['și', 'în', 'pentru', 'privind', 'asupra', 'ale', 'al', 'cu', 'din', 'unei', 'unui', 'conferința', 'istorie'],
  hu: ['az', 'és', 'egy', 'magyar', 'éves', 'évi', 'konferencia', 'konferenciája', 'egyesület', 'között', 'vagy', 'nemzetközi', 'tudományos',
    'kihívások', 'változások', 'korban', 'kori', 'történet', 'története', 'műhely', 'előadás'],
};
const LETTRES: [RegExp, string, number][] = [[/[șț]/u, 'ro', 3], [/[őű]/u, 'hu', 3], [/[ãõ]/u, 'pt', 2], [/ñ/u, 'es', 2], [/ß/u, 'de', 2], [/[ąęłńśźż]/u, 'pl', 3], [/[čřůě]/u, 'cs', 3]];

function scores(texte: string): Record<string, number> {
  const bas = texte.toLowerCase();
  const mots = bas.split(/[^\p{L}]+/u).filter(Boolean);
  const s: Record<string, number> = {};
  for (const [l, liste] of Object.entries(OUTILS)) s[l] = mots.filter(m => liste.includes(m)).length;
  for (const [re, l, n] of LETTRES) if (re.test(bas)) s[l] = (s[l] ?? 0) + n;
  // Terminaisons propres à une langue (« revisión », « dipendenze… formazione », « transformação », « Forschung »).
  for (const m of mots) {
    if (/(ción|ciones)$/.test(m)) s.es = (s.es ?? 0) + 1;
    else if (/(zione|zioni)$/.test(m)) s.it = (s.it ?? 0) + 1;
    else if (/(ção|ções)$/.test(m)) s.pt = (s.pt ?? 0) + 1;
    else if (m.length > 5 && /(ung|ungen|keit|schaft)$/.test(m)) s.de = (s.de ?? 0) + 1;
  }
  return s;
}
function meilleure(s: Record<string, number>, mini: number): string | null {
  const tri = Object.entries(s).sort((a, b) => b[1] - a[1]);
  const [l1, s1] = tri[0] ?? ['', 0], s2 = tri[1]?.[1] ?? 0;
  return s1 >= mini && s1 >= 2 * s2 ? l1 : null;
}

/** Sources dont le résumé est RÉDIGÉ par notre recherche (en français par consigne) : il ne dit rien de la langue de l'événement. */
export const resumeRedige = (source?: string | null, id?: string | null) =>
  ['recherche-web', 'agenda-surveille', 'ia-themes', 'listes'].includes(String(source ?? '')) || /^\d{4}-\d{2}-\d{2}-/.test(String(id ?? ''));

/** Langue de l'événement, lue dans le titre ET le résumé (le titre court seul ne suffit pas : « Maclure », « Daston »).
 *  Un titre long et net décide seul ; sinon le titre compte double et le résumé s'y ajoute, s'il vient de la source.
 *  Sans indice net : null (la langue enregistrée reste). « autre » pour une écriture non latine. */
export function langueDuTexte(titre: string, resume = '', resumeFiable = true): string | null {
  const t = decoderEntites(titre ?? '');
  // Écriture non latine : seulement si elle fait une vraie part du titre (un « α » ou un « μ » dans un titre anglais ne compte pas).
  const autres = (t.match(/[Ѐ-ӿͰ-Ͽ֐-ۿ぀-ヿ一-鿿]/gu) ?? []).length, latines = (t.match(/[a-zà-ÿ]/giu) ?? []).length;
  if (autres >= 3 && autres >= latines * 0.3) return 'autre';
  const st = scores(t);
  const nbMots = t.split(/[^\p{L}]+/u).filter(x => x.length > 1).length;
  const seul = meilleure(st, nbMots >= 6 ? 3 : 4);
  if (seul) return seul;
  const r = resumeFiable ? decoderEntites(resume ?? '').slice(0, 500) : '';
  if (!r) return meilleure(st, 2);
  const sr = scores(r);
  const total: Record<string, number> = {};
  for (const l of new Set([...Object.keys(st), ...Object.keys(sr)])) total[l] = 2 * (st[l] ?? 0) + (sr[l] ?? 0);
  return meilleure(total, 4);
}

/** Langue à afficher pour un événement (fiche, exemples de l'accueil, tri) : la langue détectée, sinon celle enregistrée. */
export function langueEvenement(e: { titre: string; resume?: string | null; langue?: string | null; source?: string | null; id?: string | null }) {
  return langueDuTexte(e.titre, e.resume ?? '', !resumeRedige(e.source, e.id)) ?? e.langue ?? '';
}

// ---------- Titres proches (doublons entre sources) ----------

const sansAccents = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
// Mots vides et mots de genre (« journée », « séminaire »…) : deux « Journée d'étude » le même jour ne sont pas le même événement.
const VIDES = new Set(('le la les des du de et une un pour dans sur au aux est par avec entre en a l d the of and in for on with to an at by from its '
  + 'der die das und fur von im zur zum el los las del y para con il della di e o do da '
  + 'journee journees etude etudes colloque colloques seminaire seminaires seminar seminars conference conferences lecture lectures '
  + 'workshop workshops atelier ateliers table ronde rencontre rencontres soutenance these presentation ouvrage livre book session '
  + 'seance cycle international internationale annual edition symposium congres congress day days journees '
  + 'agenda prochainement manifestations scientifiques theme evenement evenements event events save date grand public').split(' '));
export function motsTitre(t: string): string[] {
  return [...new Set(sansAccents(decoderEntites(t ?? '')).split(/[^a-z0-9]+/).filter(m => m.length >= 3 && !VIDES.has(m) && !/^\d+$/.test(m)))];
}
function trigrammes(s: string) {
  const x = ` ${s} `; const r = new Map<string, number>();
  for (let i = 0; i < x.length - 2; i++) { const g = x.slice(i, i + 3); r.set(g, (r.get(g) ?? 0) + 1); }
  return r;
}
function dice(a: string, b: string) {
  const ta = trigrammes(a), tb = trigrammes(b); let commun = 0, na = 0, nb = 0;
  for (const v of ta.values()) na += v; for (const v of tb.values()) nb += v;
  for (const [g, v] of ta) commun += Math.min(v, tb.get(g) ?? 0);
  return na + nb ? (2 * commun) / (na + nb) : 0;
}
/** Deux titres désignent-ils le même événement ? Mêmes mots porteurs ; les mots du plus court tous dans le plus long
 *  (au moins deux, et au moins 10 lettres) ; ou presque la même écriture (une faute de frappe : « intellidence »). */
export function titresProches(a: string, b: string): boolean {
  const ma = motsTitre(a), mb = motsTitre(b);
  if (!ma.length || !mb.length) return false;
  const [court, long] = ma.length <= mb.length ? [ma, mb] : [mb, ma];
  const setLong = new Set(long);
  if (court.length >= 2 && court.join('').length >= 10 && court.every(m => setLong.has(m))) return true;
  return dice(ma.join(' '), mb.join(' ')) >= 0.85;
}
/** Deux lieux compatibles : même ville, ou l'une des deux inconnue (« lieu à préciser »). */
export function villesCompatibles(a?: string | null, b?: string | null) {
  const x = sansAccents(a ?? '').replace(/[^a-z]+/g, ''), y = sansAccents(b ?? '').replace(/[^a-z]+/g, '');
  return !x || !y || x === y || x.startsWith(y) || y.startsWith(x);
}
/** Deux heures compatibles : l'une inconnue, ou à une heure près (accueil à 13 h, début à 13 h 30 : « Product liability »). */
export function heuresCompatibles(a?: string | null, b?: string | null) {
  const min = (h: string) => { const m = String(h ?? '').match(/(\d{1,2})\s*(?:h|:)?\s*(\d{2})?/); return m ? +m[1] * 60 + +(m[2] ?? 0) : null; };
  const x = min(a ?? ''), y = min(b ?? '');
  return x == null || y == null || Math.abs(x - y) <= 60;
}

// AFF23 (revue du 14/12/2026) : données brutes visibles telles quelles. Un titre d'emploi du temps
// (« Histoire des institutions coloniales _ BLOC_COMMUN_Pr E. Gasparini _ 10h12h _ SALLE BRY ») garde son intitulé ; les
// morceaux séparés par « _ » qui ne sont qu'un code, un horaire ou une salle sont retirés, les autres reliés par un tiret.
const MORCEAU_BRUT = /^(?:[A-Z0-9]+(?:_[A-Z0-9]+)+\S*|\d{1,2}\s*h\s*\d{0,2}(?:\s*-?\s*\d{1,2}\s*h\s*\d{0,2})?|(?:salle|amphi\w*|room|bat\w*|bât\w*)\b.*)$/i;
export function nettoyerTitreBrut(titre: string): string {
  const t = String(titre ?? '');
  if (!/\s_\s/.test(t)) return t;
  const morceaux = t.split(/\s+_\s+/).map(m => m.replace(/^(?:[A-Z0-9]{2,}_)+/, '').trim()).filter(m => m && !MORCEAU_BRUT.test(m));
  return morceaux.length ? morceaux.join(' - ') : t;
}
/** Parenthèse ouverte jamais refermée (« Polynésie Française (98702 Faa'a ou en visio ») : refermée en fin de texte. */
export function fermerParentheses(s: string): string {
  const t = String(s ?? '');
  const manque = (t.match(/\(/g)?.length ?? 0) - (t.match(/\)/g)?.length ?? 0);
  return manque > 0 ? t.replace(/\s+$/, '') + ')'.repeat(manque) : t;
}
