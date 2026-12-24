// Recherche libre de l'agenda (P7-06 et P6-09 des tests à l'aveugle, 02/12/2026).
//
// Ce que les testeurs ont relevé : morceaux de mots (« LISE » donnait des prénoms, « cheval » des piles à combustible via
// « Chevalier »), ni racine ni pluriel (« grève » ne trouvait pas « grévistes »), ni traduction (« causality » 0 quand
// « causalité » trouvait des titres anglais), rien de proposé à 0 résultat, homonymes mêlés à ce qui compte pour la
// personne, et aucun moyen de savoir où le mot avait été trouvé.
//
// Choix du 02/12/2026 :
//  - mots ENTIERS comparés par leurs racines (src/lib/racines.ts : Snowball français recopié, règles anglaises légères),
//    sans accents ; un mot tapé trouve aussi ses dérivés en -iste et -isme (racine large, dans un seul sens) ;
//  - un mot de 4 lettres au plus reste comparé tel quel, accents compris (« Uber » ne trouve pas « über ») ;
//  - un sigle tapé en capitales (« LISE », « AFDT ») ne trouve que le même sigle écrit en capitales ;
//  - une racine longue (7 lettres et plus) tolère une lettre d'écart, comptée comme indice faible : « plateformes » trouve
//    « Platform Capitalism » ;
//  - traductions tirées des étiquettes des événements, les mêmes que pour les sujets (traductionsConnues de tri.ts, aucun
//    appel à un modèle) : « causality » cherche aussi « causalité » ;
//  - index inversé construit une fois par chargement de l'agenda (mémoire attachée à d.prep) : une recherche ne parcourt
//    que les événements qui contiennent les mots tapés ;
//  - à pertinence égale, les événements des disciplines du profil d'abord, puis la date ; sous chaque résultat qui n'a
//    pas tous les mots dans son titre, l'endroit où ils ont été trouvés (intervenants, mots-clés, résumé, lieu).
// L'ancienne fonction (début de mot, sans racines) reste dans tri.ts sous le nom rechercherPreselection : elle sert à la
// présélection du classement par Opus (classement.ts), qui ne doit pas changer.
import { cotePays } from './lieux';
import { normaliser, aujourdhui, trieBrut, traductionsConnues, type Donnees, type Trie, type Format, type OptionsRecherche } from './tri';
import type { Profil } from './profil';
import { racinesDe, racineFr, racineLarge } from './racines';
import { indexFournis } from './etat-prepare';
import v8 from 'node:v8';

const sansAccents = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '');
const MOT = /[\p{L}\p{N}]+/gu;
/** Petits mots qui ne sont jamais exigés (l'expression entière, elle, les garde). */
const VIDES = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'et', 'en', 'a', 'au', 'aux', 'un', 'une', 'sur', 'pour', 'par', 'dans',
  'avec', 'the', 'of', 'and', 'in', 'on', 'for', 'to', 'an', 'der', 'die', 'das', 'und', 'von', 'zur', 'zum', 'im', 'el', 'los', 'las', 'y',
  'il', 'lo', 'gli', 'e', 'di', 'del', 'della', 'con', 'per']);

/** Champs cherchés, du plus fort au plus faible. */
export type ChampTrouve = 'titre' | 'intervenants' | 'mots_cles' | 'resume' | 'etiquettes' | 'lieu';
const CHAMPS: ChampTrouve[] = ['titre', 'intervenants', 'mots_cles', 'resume', 'etiquettes', 'lieu'];
const POIDS = [10, 7, 5, 4, 3, 2];
// F2 (passe C3, Z7-11, 24/12/2026) : « assistants de preuve » donnait en premier une conférence de science politique sur le
// Cambodge, retenue pour « Assistant Professor » (résumé) et « Evidence » (titre). Les intitulés de poste des intervenants
// (« Assistant Professor », « Research Fellow », « maître de conférences », « chargée de recherche ») ne disent rien du sujet :
// dans les intervenants et le résumé, ils sont retirés du texte cherché, et coupent la proximité entre les mots voisins.
const POSTES = new RegExp([
  String.raw`\b(assistant|associate|full|visiting|adjunct|emerit(us|a)|research|teaching|clinical|honorary|distinguished|tenure[- ]track)\s+professors?\b`,
  String.raw`\bprofessors?\s+(emerit(us|a)|of\s+practice)\b`,
  String.raw`\b(research|teaching|graduate|postdoctoral|post-?doctoral|doctoral)\s+(assistants?|associates?|fellows?|scientists?|researchers?|students?)\b`,
  String.raw`\bpost-?docs?\b`,
  String.raw`\bprofesseure?s?\s+(assistante?s?|associée?s?|invitée?s?|émérites?|des\s+universités|agrégée?s?)\b`,
  String.raw`\bmaîtres?(se)?s?\s+de\s+conférences?\b`, String.raw`\bma[iî]tres?\s+assistante?s?\b`,
  String.raw`\b(chargée?s?|directeur|directrice|directeurs|directrices|ingénieure?s?)\s+de\s+recherches?\b`,
  String.raw`\bassistante?s?\s+(de\s+recherche|d['’]enseignement|hospitalo-universitaires?)\b`,
  String.raw`\battachée?s?\s+temporaires?\s+d['’]enseignement(\s+et\s+de\s+recherche)?\b`,
  String.raw`\bwissenschaftliche[rn]?\s+mitarbeiter(in|innen)?\b`,
  String.raw`\bprofesor(a|es)?\s+(asistente|titular|asociad[oa]|invitad[oa])s?\b`, String.raw`\bprofessor(e|i|essa)\s+(associat[oa]|ordinari[oa])\b`,
].join('|'), 'giu');
export const sansPostes = (s: string) => (s ?? '').replace(POSTES, ' ; ');
const texteChamp = (e: Donnees['prep'][number]['e'], f: number) =>
  f === 0 ? e.titre : f === 1 ? sansPostes(e.intervenants) : f === 2 ? e.themes.join(' ; ') : f === 3 ? sansPostes(e.resume) : f === 4 ? (e.etiquettes ?? []).join(' ; ') : `${e.lieu} ; ${e.ville}`;
const minuscule = (x: string) => x.normalize('NFC').toLowerCase();
const minNFC = (x: string) => x.toLowerCase();   // texte déjà en NFC
const estSigle = (x: string) => x.length >= 2 && x.length <= 8 && /^\p{Lu}[\p{Lu}\p{N}]*$/u.test(x);

// ---------------------------------------------------------------- index
type Index = {
  parCle: Map<string, number>;       // mot en minuscules (accents compris), ou « ^sigle », -> identifiant
  cles: string[]; df: Int32Array;    // identifiant -> mot ; nombre d'événements qui le contiennent
  parNorm: Map<string, number[]>;    // forme sans accents -> mots
  parRacine: Map<string, number[]>;  // racine -> mots
  parLarge: Map<string, number[]>;   // racine large (-iste, -isme ôtés) -> mots
  racinesParLongueur: Map<number, string[]>;
  normsParLongueur: Map<number, string[]>;
  debut: Int32Array; post: Int32Array;   // identifiant -> (événement * 8 + champ)
  titreN: string[]; fondN: string[];
  disc: Set<string>[];               // racines des disciplines, mots-clés et étiquettes de chaque événement
  enMinuscules: Set<number>;         // mots écrits au moins une fois en minuscules hors du titre (mots courants)
};
const indexMemo = new WeakMap<object, Index>();
// Racines par mot, gardées d'un chargement de l'agenda à l'autre (les mots changent peu d'un jour à l'autre).
const racinesMemo = new Map<string, { r: string[]; l: string | null; fr: string }>();
function racinesMot(cle: string) {
  let x = racinesMemo.get(cle);
  if (!x) {
    if (racinesMemo.size > 400_000) racinesMemo.clear();
    const r = racinesDe(cle), fr = sansAccents(racineFr(cle));
    x = { r, l: racineLarge(fr), fr };
    racinesMemo.set(cle, x);
  }
  return x;
}
const pousser = <K>(m: Map<K, number[]>, k: K, v: number) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };

function indexDe(d: Donnees): Index {
  const deja = indexMemo.get(d.prep);
  if (deja) return deja;
  // Index préparé au build avec l'agenda (src/lib/etat-prepare.ts) : même calcul, fait une fois pour toutes.
  // 14/12/2026 : l'index est rangé sérialisé à part dans l'état (0,3 à 0,5 s de relecture) et n'est relu qu'ici, au premier
  // besoin ; sans recherche ni raison à compléter, c'est après l'envoi de la page (prechaufferRecherche).
  const fourni = indexFournis.get(d.prep);
  if (fourni) {
    const ix = (fourni instanceof Uint8Array ? v8.deserialize(fourni) : fourni) as Index;
    indexMemo.set(d.prep, ix); indexFournis.delete(d.prep);
    return ix;
  }
  return construireIndex(d);
}
/** Pour collecte/etat-prepare.ts (build) : l'index de la recherche d'un agenda préparé. */
export const _indexPourEtat = (d: Donnees) => construireIndex(d);
function construireIndex(d: Donnees): Index {
  const parCle = new Map<string, number>(), cles: string[] = [];
  let paires = new Int32Array(1 << 20), np = 0;
  const ajouter = (id: number, v: number) => {
    if (np + 2 > paires.length) { const p2 = new Int32Array(paires.length * 2); p2.set(paires); paires = p2; }
    paires[np++] = id; paires[np++] = v;
  };
  const idDe = (k: string) => { let id = parCle.get(k); if (id === undefined) { id = cles.length; cles.push(k); parCle.set(k, id); } return id; };
  const titreN: string[] = [], fondN: string[] = [], disc: Set<string>[] = [];
  const enMinuscules = new Set<number>();
  d.prep.forEach(({ e }, i) => {
    titreN.push(' ' + normaliser(e.titre) + ' ');
    fondN.push(' ' + normaliser(`${e.titre} ; ${sansPostes(e.resume)} ; ${e.themes.join(' ; ')}`) + ' ');
    const ds = new Set<string>();
    for (const x of [...(e.disciplines ?? []), ...e.themes, ...(e.etiquettes ?? [])]) for (const m of minuscule(x).match(MOT) ?? []) if (m.length > 3) ds.add(racinesMot(m).fr);
    disc.push(ds);
    for (let f = 0; f < CHAMPS.length; f++) {
      const vus = new Set<number>();
      for (const brut of texteChamp(e, f).normalize('NFC').match(MOT) ?? []) {
        const low = minNFC(brut), id = idDe(low);
        vus.add(id);
        // Un mot écrit en minuscules hors du titre et des étiquettes est un mot courant, pas un nom propre.
        if (f !== 0 && f !== 4 && brut[0] === low[0] && /\p{L}/u.test(brut[0])) enMinuscules.add(id);
        if (estSigle(brut)) vus.add(idDe('^' + low));
      }
      for (const id of vus) ajouter(id, i * 8 + f);
    }
  });
  // Index inversé compact : pour chaque mot, la suite de ses (événement, champ).
  const n = cles.length, debut = new Int32Array(n + 1), df = new Int32Array(n), dernier = new Int32Array(n).fill(-1);
  for (let k = 0; k < np; k += 2) debut[paires[k] + 1]++;
  for (let i = 0; i < n; i++) debut[i + 1] += debut[i];
  const post = new Int32Array(np / 2), pos = debut.slice(0, n);
  for (let k = 0; k < np; k += 2) {
    const id = paires[k], v = paires[k + 1];
    post[pos[id]++] = v;
    const ev = v >> 3; if (dernier[id] !== ev) { dernier[id] = ev; df[id]++; }
  }
  const parNorm = new Map<string, number[]>(), parRacine = new Map<string, number[]>(), parLarge = new Map<string, number[]>();
  for (let id = 0; id < n; id++) {
    const k = cles[id];
    if (k.startsWith('^')) continue;
    pousser(parNorm, sansAccents(k), id);
    if (k.length <= 2) continue;
    const { r, l } = racinesMot(k);
    for (const x of r) pousser(parRacine, x, id);
    if (l) pousser(parLarge, l, id);
  }
  const parLongueur = (m: Map<string, number[]>) => { const r = new Map<number, string[]>(); for (const k of m.keys()) pousser(r as any, k.length, k as any); return r as unknown as Map<number, string[]>; };
  const index: Index = { parCle, cles, df, parNorm, parRacine, parLarge, racinesParLongueur: parLongueur(parRacine), normsParLongueur: parLongueur(parNorm),
    debut, post, titreN, fondN, disc, enMinuscules };
  indexMemo.set(d.prep, index);
  return index;
}

/** Distance d'édition bornée : renvoie max + 1 dès qu'elle est dépassée. */
function distance(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prec = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cour = [i]; let mini = i;
    for (let j = 1; j <= b.length; j++) { const v = Math.min(prec[j] + 1, cour[j - 1] + 1, prec[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); cour.push(v); if (v < mini) mini = v; }
    if (mini > max) return max + 1;
    prec = cour;
  }
  return prec[b.length];
}

// ---------------------------------------------------------------- mots tapés
/** Qualité d'une correspondance : 3 même mot (accents compris), 2,6 même mot sans accents, 2,4 même racine, 2 traduction ;
 *  en dessous de 2, indice faible (dérivé en -iste ou -isme, une lettre d'écart). */
type Correspondances = Map<number, number>;
const FORT = 2;
function correspondances(ix: Index, brut: string, traduction = false): Correspondances {
  const res: Correspondances = new Map();
  const garder = (id: number | undefined, q: number) => { if (id !== undefined && (res.get(id) ?? 0) < q) res.set(id, q); };
  const low = minuscule(brut), n = sansAccents(low);
  if (traduction) {
    // Traduction tirée des étiquettes : le mot lui-même et ses racines d'au moins 5 lettres. Une racine courte venue de
    // l'autre langue ferait un faux ami (« horse », traduction de « cheval », a pour racine française « hors »).
    for (const id of ix.parNorm.get(n) ?? []) garder(id, 2);
    for (const x of racinesMot(low).r) if (x.length >= 5) for (const id of ix.parRacine.get(x) ?? []) garder(id, 2);
    return res;
  }
  // Sigle tapé en capitales : le même sigle en capitales seulement (« LISE » n'est pas le prénom Lise). Au-delà de
  // 4 lettres, s'il est absent sous cette forme, on le cherche comme un mot (« ROUEN » tapé en capitales).
  if (estSigle(brut) && brut.length >= 2) {
    garder(ix.parCle.get('^' + low), 3);
    if (res.size || n.length <= 4) return res;
  }
  if (n.length <= 4) {
    // Mot court : tel qu'il est tapé, avec ses accents, au singulier ou au pluriel.
    garder(ix.parCle.get(low), 3);
    for (const v of [low + 's', low + 'x', /[sx]$/.test(low) && low.length > 2 ? low.slice(0, -1) : '']) if (v) garder(ix.parCle.get(v), 2.8);
    return res;
  }
  // Mot tapé avec ses accents, et écrit ainsi dans l'agenda (« Muséum », « Saint-Étienne ») : les autres graphies
  // (« Museum », « Saint-Etienne ») restent trouvées, mais après, comme un indice faible.
  const plafond = n !== low && ix.df[ix.parCle.get(low) ?? -1] >= 3 ? 1.9 : 3;
  const garderG = (id: number | undefined, q: number) => garder(id, id !== undefined && ix.cles[id] !== low ? Math.min(q, plafond) : q);
  for (const id of ix.parNorm.get(n) ?? []) garderG(id, ix.cles[id] === low ? 3 : 2.6);
  // Nom propre : tapé avec une capitale, et jamais écrit en minuscules dans l'agenda hors des titres (« Stora », « Lestel »,
  // « Keck ») : le nom entier seulement, sans racine (Snowball ferait de « Stora » et « Storia » le même mot).
  // Un mot tapé avec une capitale et absent de l'agenda est traité de même : 0 résultat et une suggestion d'orthographe,
  // plutôt que des mots qui lui ressemblent.
  const formes = ix.parNorm.get(n);
  if (/^\p{Lu}/u.test(brut) && !formes?.some(id => ix.enMinuscules.has(id))) return res;
  const { r } = racinesMot(low);
  // Une racine de moins de 5 lettres n'est gardée que si elle ne retire qu'une flexion (« grève » -> « grev ») : Snowball
  // ôte aussi des finales verbales, et « stora » deviendrait « stor », comme « storia ».
  for (const x of r) if (x.length >= 5 || ['', 's', 'x', 'e', 'es'].some(f => n === x + f)) for (const id of ix.parRacine.get(x) ?? []) garderG(id, 2.4);
  // Dérivés : « grève » (racine grev) trouve « grévistes » (racine large grev).
  const rfr = racinesMot(low).fr;
  for (const id of ix.parLarge.get(rfr) ?? []) garder(id, 1.5);
  // Une lettre d'écart sur une racine longue (« plateform » et « platform »), même début.
  if (rfr.length >= 7) {
    for (const L of [rfr.length - 1, rfr.length, rfr.length + 1]) for (const k of ix.racinesParLongueur.get(L) ?? []) {
      if (k[0] !== rfr[0] || k === rfr || distance(k, rfr, 1) > 1) continue;
      for (const id of ix.parRacine.get(k)!) garder(id, 1.2);
    }
  }
  return res;
}

/** traduits : mots trouvés seulement par la traduction ; ils ne comptent que dans le titre, les mots-clés et les étiquettes
 *  (« Iron Horse Literary Review », dans un résumé, n'est pas un « cheval »), et jamais comme mot du titre tapé. */
type MotCherche = { brut: string; n: string; ids: Correspondances; traduits: Set<number> };
/** Les mots tapés, chacun avec ses correspondances et celles de sa traduction connue (étiquettes des événements). */
function motsCherches(d: Donnees, ix: Index, q: string): MotCherche[] {
  const bruts = (q.normalize('NFC').match(MOT) ?? []).filter(b => sansAccents(minuscule(b)).length > 1);
  const pleins = bruts.filter(b => !VIDES.has(sansAccents(minuscule(b))));
  const retenus = pleins.length ? pleins : bruts;
  const tr = traductionsConnues(d);
  return retenus.map(b => {
    const n = sansAccents(minuscule(b));
    const ids = correspondances(ix, b), traduits = new Set<number>();
    const t = tr.get(n);
    if (t && !t.includes(' ') && t !== n) for (const [id, qq] of correspondances(ix, t, true)) if (!ids.has(id)) { ids.set(id, qq); traduits.add(id); }
    return { brut: b, n, ids, traduits };
  });
}

// ---------------------------------------------------------------- disciplines du profil
const DISC_VIDES = new Set(['science', 'sciences', 'etude', 'etudes', 'studies', 'study', 'public', 'publique', 'prive', 'privee', 'general', 'generale',
  'appliquee', 'appliquees', 'humaines', 'sociales', 'contemporaine', 'moderne', 'ancienne', 'medievale']);
const discMemo = new Map<string, Set<string>>();
function racinesDisciplines(p: Profil): Set<string> {
  const k = String((p as any).discipline ?? '');
  let s = discMemo.get(k);
  if (!s) {
    s = new Set();
    for (const m of minuscule(k).match(MOT) ?? []) { const n = sansAccents(m); if (n.length > 3 && !VIDES.has(n) && !DISC_VIDES.has(n)) s.add(sansAccents(racineFr(m))); }
    if (discMemo.size > 500) discMemo.clear();
    discMemo.set(k, s);
  }
  return s;
}

// ---------------------------------------------------------------- recherche
/** Où un mot a été trouvé, s'il n'est pas dans le titre : le passage, avec le mot à mettre en évidence. */
export type Trouve = { champ: ChampTrouve; avant: string; mot: string; apres: string };
export type TrieRecherche = Trie & { trouve?: Trouve };

const horsFormat = (e: Donnees['prep'][number]['e'], format: Format) => (format === 'visio' && !(e.en_ligne || e.visio === true)) || (format === 'sur_place' && e.en_ligne);

type Candidat = { i: number; pertinence: number; niveau: number; exact: number; affinite: number; prochaine: string; masques: number[] };

/** Tous les mots tapés à moins de deux mots les uns des autres dans ce texte (« droit […] américain », « American law »). */
function rapproches(ix: Index, texte: string, mots: MotCherche[]): boolean {
  const pos: number[][] = mots.map(() => []);
  let k = 0;
  // Un mot-clé ou une phrase ne touche pas le suivant (« droit processuel » puis « Ibero-Americanas »).
  for (const segment of texte.normalize('NFC').split(/[.;:!?|]+/)) {
    for (const x of segment.matchAll(MOT)) {
      const low = minNFC(x[0]), id = ix.parCle.get(low), ids = estSigle(x[0]) ? ix.parCle.get('^' + low) : undefined;
      mots.forEach((m, j) => { if ((id !== undefined && m.ids.has(id)) || (ids !== undefined && m.ids.has(ids))) pos[j].push(k); });
      k++;
    }
    k += 100;
  }
  if (pos.some(l => !l.length)) return false;
  const marge = mots.length + 1;
  return pos[0].some(p0 => pos.every(l => l.some(p => Math.abs(p - p0) <= marge)));
}

function chercher(d: Donnees, p: Profil, q: string, opts: OptionsRecherche): { ix: Index; mots: MotCherche[]; res: Candidat[] } {
  const ix = indexDe(d);
  const mots = motsCherches(d, ix, q);
  if (!mots.length) return { ix, mots, res: [] };
  const N = d.prep.length;
  // Par mot : meilleur score par événement, champs trouvés en indice fort (bits 0 à 5) et en indice faible (bits 8 à 13).
  const scores: Float32Array[] = [], masques: Uint16Array[] = [], exacts: Uint8Array[] = [];
  for (const m of mots) {
    const s = new Float32Array(N), mk = new Uint16Array(N), ex = new Uint8Array(N);
    for (const [id, qual] of m.ids) {
      const traduit = m.traduits.has(id);
      for (let k = ix.debut[id]; k < ix.debut[id + 1]; k++) {
        const v = ix.post[k], ev = v >> 3;
        let f = v & 7;
        if (traduit && f !== 0 && f !== 2 && f !== 4) continue;
        // Seul le mot tapé (ou sa racine) fait un « mot du titre » ; une traduction ou une autre graphie y compte comme mot-clé.
        if (f === 0 && qual < 2.4) f = 2;
        const sc = POIDS[f] * qual / 3;
        if (sc > s[ev]) s[ev] = sc;
        mk[ev] |= qual >= FORT ? 1 << f : 1 << (f + 8);
        if (qual >= 3) ex[ev] = 1;
      }
    }
    scores.push(s); masques.push(mk); exacts.push(ex);
  }
  const qn = normaliser(q);
  const expression = mots.length > 1 ? ' ' + qn + ' ' : '';
  const format: Format = opts.format ?? ((p as any).format as Format) ?? 'les_deux';
  const ajd = aujourdhui();
  const disc = racinesDisciplines(p);
  const res: Candidat[] = [];
  const vus = new Set<string>();
  // Chaque mot tapé doit être trouvé (lui-même, sa racine, un dérivé ou sa traduction).
  const ordre = mots.map((_, k) => k);
  const premier = scores[0];
  for (let i = 0; i < N; i++) {
    if (!(premier[i] > 0)) continue;
    let ok = true, pertinence = 0;
    for (const k of ordre) { const sc = scores[k][i]; if (!(sc > 0)) { ok = false; break; } pertinence += sc; }
    if (!ok) continue;
    const { e } = d.prep[i];
    if (opts.type && e.type !== opts.type) continue;
    if (opts.pays && cotePays(e) !== opts.pays) continue;
    if (horsFormat(e, format)) continue;
    if (opts.gratuit && e.gratuit === false) continue;
    if (d.avis.get(e.id) === 'pas_pour_moi' && !opts.avecEcartes) continue;
    const mk = masques.map(m => m[i]);
    const toutTitre = mk.every(m => m & 1), titreOuQui = mk.every(m => m & 3), tousForts = mk.every(m => m & 0xff);
    const exprT = !!expression && ix.titreN[i].includes(expression), exprF = !!expression && ix.fondN[i].includes(expression);
    if (exprT) pertinence += 40; else if (exprF) pertinence += 15;
    // P6-09 (« droit américain » donnait « Droit de regard… Amériques ») : plusieurs mots tapés valent plus côte à côte,
    // même au pluriel ou traduits, que dispersés dans le titre.
    const plusieurs = mots.length > 1;
    const procheT = plusieurs && !exprT && toutTitre && rapproches(ix, e.titre, mots);
    const procheF = plusieurs && !exprT && !procheT && (exprF || rapproches(ix, `${sansPostes(e.resume)} . ${e.themes.join(' . ')} . ${(e.etiquettes ?? []).join(' . ')}`, mots));
    // Niveaux : expression dans le titre ; mots côte à côte dans le titre ; un seul mot dans le titre, ou mots côte à côte
    // ailleurs ; mots épars dans le titre, ou titre et intervenants ; tous les mots trouvés tels quels, par leur racine ou
    // leur traduction ; puis le reste (dérivés, une lettre d'écart).
    const niveau = exprT ? 5 : procheT ? 4 : (!plusieurs && toutTitre) || procheF ? 3 : toutTitre || titreOuQui ? 2 : tousForts ? 1 : 0;
    // Mots trouvés tels que tapés, accents compris (« Muséum » avant « Museum », « Saint-Étienne » avant « Saint-Etienne »).
    const exact = exacts.every(x => x[i]) ? 1 : 0;
    const cle = normaliser(e.titre) + '|' + e.date_debut;
    if (vus.has(cle)) continue;
    vus.add(cle);
    let affinite = 0;
    if (disc.size) for (const r of disc) if (ix.disc[i].has(r)) { affinite = 1; break; }
    const prochaine = e.seances.find(s => s >= ajd) ?? e.date_debut;
    res.push({ i, pertinence, niveau, exact, affinite, prochaine, masques: mk });
  }
  // Quand l'expression exacte est trouvée dans au moins 3 événements, les mots épars sont du bruit (P4-19, « Rennes 2 »).
  const avecExpr = expression ? res.filter(r => ix.titreN[r.i].includes(expression) || ix.fondN[r.i].includes(expression)) : [];
  // F2 (C3, Z7-11) : de même, dès qu'un événement a tous les mots côte à côte ou l'expression (niveau 3 et plus), ceux qui
  // n'ont les mots qu'épars dans des champs différents (niveau 1 et moins : un mot dans le titre, l'autre dans le résumé) ne
  // sont plus des résultats. Une recherche d'un seul mot n'est pas concernée.
  const groupe = mots.length > 1 && res.some(r => r.niveau >= 3);
  const garde = avecExpr.length >= 3 ? avecExpr : groupe ? res.filter(r => r.niveau >= 2) : res;
  // P6-09 : niveau, mots tels que tapés, puis les disciplines du profil (homonymes : « Sachs » de Goldman Sachs), puis la date.
  garde.sort((a, b) => b.niveau - a.niveau || b.exact - a.exact || b.affinite - a.affinite || a.prochaine.localeCompare(b.prochaine) || b.pertinence - a.pertinence);
  return { ix, mots, res: garde };
}

/** Passage où le mot a été trouvé, dans le champ le plus parlant qui n'est pas le titre. */
function passage(ix: Index, e: Donnees['prep'][number]['e'], m: MotCherche, masque: number): Trouve | undefined {
  for (const f of [1, 2, 3, 4, 5]) {
    if (!(masque & (1 << f)) && !(masque & (1 << (f + 8)))) continue;
    const texte = texteChamp(e, f).replace(/\s+/g, ' ');
    for (const x of texte.matchAll(MOT)) {
      const low = minuscule(x[0]);
      const id = ix.parCle.get(low), ids = estSigle(x[0]) ? ix.parCle.get('^' + low) : undefined;
      if (!((id !== undefined && m.ids.has(id)) || (ids !== undefined && m.ids.has(ids)))) continue;
      const a = x.index!, b = a + x[0].length;
      let debut: number, fin: number;
      if (f === 3) {
        // Résumé : quelques mots de part et d'autre.
        debut = Math.max(0, a - 70); fin = Math.min(texte.length, b + 70);
        if (debut > 0) { const s = texte.indexOf(' ', debut); debut = s >= 0 && s < a ? s + 1 : debut; }
        if (fin < texte.length) { const s = texte.lastIndexOf(' ', fin); fin = s > b ? s : fin; }
      } else {
        // Intervenants, mots-clés, étiquettes, lieu : l'élément de la liste qui le contient.
        const sep = /[,;\n]/;
        debut = a; while (debut > 0 && !sep.test(texte[debut - 1])) debut--;
        fin = b; while (fin < texte.length && !sep.test(texte[fin])) fin++;
        while (texte[debut] === ' ') debut++;
        if (a - debut > 60) debut = texte.indexOf(' ', a - 60) + 1;
        if (fin - b > 60) fin = texte.lastIndexOf(' ', b + 60);
      }
      return { champ: CHAMPS[f], avant: (debut > 0 && f === 3 ? '…' : '') + texte.slice(debut, a), mot: texte.slice(a, b), apres: texte.slice(b, fin) + (fin < texte.length && f === 3 ? '…' : '') };
    }
  }
  return undefined;
}

/** Recherche libre de la page Agenda (voir l'en-tête du fichier). Mêmes filtres que l'ancienne : format, « Sans les payants »,
 *  type et événements écartés ; les sujets et le trajet ne filtrent pas. */
export function rechercher(d: Donnees, p: Profil, q: string, opts: OptionsRecherche = {}, max = 80): TrieRecherche[] {
  const { ix, mots, res } = chercher(d, p, q, opts);
  return res.slice(0, max).map(r => {
    const { e } = d.prep[r.i];
    const t: TrieRecherche = { ...trieBrut(d, p, e), zone: 'proche' };
    // Le premier mot qui n'est pas dans le titre dit où il a été trouvé.
    const k = r.masques.findIndex(m => !(m & 1));
    if (k >= 0) { const tr = passage(ix, e, mots[k], r.masques[k]); if (tr) t.trouve = tr; }
    return t;
  });
}

/** À 0 résultat : la même recherche avec le mot connu de l'agenda le plus proche par l'orthographe (« préjudise » ->
 *  « préjudice »), seulement si elle donne des résultats. */
export function suggererRecherche(d: Donnees, p: Profil, q: string, opts: OptionsRecherche = {}): string | null {
  const ix = indexDe(d);
  const bruts = q.normalize('NFC').match(MOT) ?? [];
  if (!bruts.length || bruts.length > 5) return null;
  let change = false;
  const corriges = bruts.map(b => {
    const n = sansAccents(minuscule(b));
    if (n.length < 4 || VIDES.has(n) || /\d/.test(n) || correspondances(ix, b).size) return b;
    // P8-10 (passe 8, 02/12/2026) : « LiRIS » devenait « Lisis », « ACTé » « Alte », « JIST » « Jwst » : un mot qui porte au
    // moins deux capitales est un sigle ou un nom d'unité, jamais corrigé.
    if ((b.match(/\p{Lu}/gu) ?? []).length >= 2) return b;
    const max = n.length >= 8 ? 2 : 1;
    // Mot tapé avec une capitale : un nom propre de l'agenda (« Marguenot » ne doit pas devenir « marquent »).
    const nomPropre = /^\p{Lu}/u.test(b);
    let meilleur: { k: string; d: number; df: number } | null = null;
    for (let L = n.length - max; L <= n.length + max; L++) for (const k of ix.normsParLongueur.get(L) ?? []) {
      if (k[0] !== n[0]) continue;
      const dd = distance(k, n, max); if (dd > max) continue;
      const ids = ix.parNorm.get(k)!, df = ids.reduce((s, id) => s + ix.df[id], 0);
      if (nomPropre && ids.some(id => ix.enMinuscules.has(id))) continue;
      if (df < 1) continue;
      if (!meilleur || dd < meilleur.d || (dd === meilleur.d && df > meilleur.df)) meilleur = { k, d: dd, df };
    }
    if (!meilleur) return b;
    change = true;
    // La forme la plus fréquente du mot (avec ses accents) : « préjudice » plutôt que « prejudice ».
    const ids = ix.parNorm.get(meilleur.k)!;
    const forme = ix.cles[ids.reduce((a, id) => (ix.df[id] > ix.df[a] ? id : a), ids[0])];
    return /^\p{Lu}/u.test(b) ? forme[0].toUpperCase() + forme.slice(1) : forme;
  });
  if (!change) return null;
  const s = corriges.join(' ');
  return chercher(d, p, s, opts).res.length ? s : null;
}

/** D7 (tests C1, 14/12/2026) : « contentieux climatique », « marché du carbone », « assistant de preuve » donnaient 0 sans
 *  aucune piste. À 0 résultat d'une recherche de plusieurs mots, chaque mot porteur qui trouve seul quelque chose, avec son
 *  nombre de résultats (3 au plus, les plus précis d'abord : le moins de résultats). */
export function pistesMots(d: Donnees, p: Profil, q: string, opts: OptionsRecherche = {}): { mot: string; n: number }[] {
  const bruts = (q.normalize('NFC').match(MOT) ?? []).filter(b => { const n = sansAccents(minuscule(b)); return n.length >= 3 && !VIDES.has(n); });
  if (bruts.length < 2 || bruts.length > 6) return [];
  const vus = new Set<string>();
  const res: { mot: string; n: number }[] = [];
  for (const b of bruts) {
    const k = sansAccents(minuscule(b)); if (vus.has(k)) continue; vus.add(k);
    const n = chercher(d, p, b, opts).res.length;
    if (n > 0) res.push({ mot: b, n });
  }
  return res.sort((a, b) => a.n - b.n).slice(0, 3);
}

/** Prépare l'index de la recherche en tâche de fond (après l'envoi de la page) quand l'agenda vient d'être rechargé :
 *  sa construction prend 0,7 à 1,1 s sur 10 000 événements (mesuré le 02/12/2026), qu'on évite ainsi à la première
 *  recherche qui suit. Ne fait rien si l'index de cet agenda existe déjà. */
export function prechaufferRecherche(d: Donnees): Promise<void> | null {
  if (indexMemo.has(d.prep)) return null;
  return new Promise(ok => setTimeout(() => { try { indexDe(d); } catch (e) { console.error('index de la recherche :', (e as Error).message); } ok(); }, 50));
}
