// Suggestions de sujets pendant la saisie (C1 et C2, validées par Nathan le 11/12/2026 ; choix dans ETAT-DE-L-ART.md,
// « Suggestions de sujets (chercheurs) »). Dès le premier sujet ou domaine saisi, des pistes qui aident et inspirent, chacune
// avec sa provenance, toutes tirées des événements à venir de l'agenda (instantané en mémoire, aucune lecture de Neon ici) :
//   - « souvent avec » : les termes posés sur les mêmes événements que le sujet (étiquettes et mots-clés des sources),
//     pondérés par leur rareté dans tout l'agenda (un terme présent partout n'apprend rien) ;
//   - « proche par le sens » : les termes des événements les plus proches du sujet par le modèle local e5 (empreintes déjà
//     calculées), qui ne partagent aucun mot avec lui : l'autre sphère, sans modèle appelé ;
//   - « plus large » et « plus précis » : une partie du sujet qui ramène plus, un terme de l'agenda qui le contient et le précise ;
//   - « un pont vers une autre discipline » : les ponts déjà calculés pour ce sujet (table ponts) ;
//   - « va avec plusieurs de tes sujets » : un terme que deux sujets au moins font remonter.
// Règle de Nathan : rien d'inventé ni d'invérifié. Chaque terme proposé est compté par la MÊME correspondance que la liste
// (correspond, src/lib/tri.ts) sur les événements à venir, et n'est proposé que s'il en ramène au moins un.
// Ce fichier ne modifie pas src/lib/tri.ts : l'empreinte de son code garde la préparation rangée dans l'instantané.
import { correspond, construireSujet, normaliser, motTropGeneral, motAmbigu, clesDeRepli, contexteDisciplines, traductionsConnues,
  type Donnees, type Sujet } from './tri';

export type Provenance = 'plusieurs' | 'souvent' | 'sens' | 'large' | 'precis' | 'pont' | 'partage';
export type Suggestion = { t: string; n: number; note?: string };
export type Groupe = { cle: Provenance; pour: string; items: Suggestion[] };

type Prep = Donnees['prep'][number];
type Index = {
  /** Par événement (même ordre que prep) : clés normalisées de ses étiquettes et mots-clés de source. */
  termes: string[][];
  /** Nombre d'événements qui portent chaque clé. */
  df: Map<string, number>;
  /** Pour chaque clé, quelques événements qui la portent (pour retrouver sa forme écrite). */
  ou: Map<string, number[]>;
  /** Forme écrite d'un mot-clé de source (accents et majuscules d'origine). */
  brut: Map<string, string>;
  /** Rang de chaque entrée de prep. */
  rang: Map<Prep, number>;
  /** Nombre de sources distinctes qui emploient chaque clé : un terme d'une seule source est souvent le nom d'un cycle,
   *  d'une salle ou d'une rubrique de son site (« Transatlantic Cultures », « Soirée lecture »), pas un sujet. */
  sources: Map<string, number>;
  /** Empreinte moyenne de tout l'agenda : retirée avant de comparer (voir COHERENCE). */
  moyen: Float32Array | null;
};
const index = new WeakMap<object, Index>();

// Mots de format, de genre ou de lieu de publication : ils décrivent la forme d'un événement, pas un sujet de recherche.
const FORMATS = new Set(['seminaire', 'seminaires', 'seminar', 'seminars', 'seminario', 'conference', 'conferences', 'colloque', 'colloques',
  'colloquium', 'symposium', 'workshop', 'atelier', 'ateliers', 'journee d etude', 'journees d etude', 'journee d etudes', 'study day',
  'table ronde', 'round table', 'roundtable', 'webinaire', 'webinar', 'appel a communications', 'appel a contributions', 'appel a articles',
  'appel a propositions', 'appel a chapitres', 'appel a textes', 'call for papers', 'call for proposals', 'call for chapter proposals',
  'call for abstracts', 'call for contributions', 'call for articles', 'cfp', 'soutenance', 'soutenance de these', 'soutenance d hdr', 'these',
  'these de doctorat', 'phd defense', 'phd defence', 'doctorat', 'hdr', 'ouvrage collectif', 'edited volume', 'numero special', 'numero thematique',
  'special issue', 'dossier thematique', 'revue', 'journal', 'en ligne', 'online', 'hybride', 'hybrid', 'visio', 'visioconference',
  'conference en ligne', 'online conference', 'online symposium', 'symposium en ligne', 'exposition', 'exhibition', 'projection', 'festival',
  'rencontre', 'rencontres', 'cycle de conferences', 'lecture', 'lectures', 'talk', 'keynote', 'presentation', 'ecole d ete', 'summer school',
  'ecole d hiver', 'winter school', 'formation', 'masterclass', 'master class', 'prix', 'bourse', 'bourses', 'financement', 'appel', 'appel a projets',
  'call for applications', 'inscription', 'gratuit', 'recrutement', 'postdoc', 'post doctorat', 'congres', 'congress', 'convention',
  'annual meeting', 'assemblee generale', 'conference internationale', 'international conference', 'colloque international', 'journee scientifique',
  'seminaire de recherche', 'research seminar', 'seminaire doctoral', 'doctoral seminar', 'conference publique', 'public lecture',
  'appel a communication', 'appel a candidatures', 'sciences humaines et sociales', 'humanities', 'humanites', 'sciences sociales', 'social sciences',
  'interdisciplinarite', 'interdisciplinary', 'interdisciplinarity', 'dissertation', 'dissertations', 'methodologies', 'methodology', 'methodologie', 'authors', 'auteurs', 'scholarly journal', 'books', 'livres', 'anniversaire', 'anniversary', 'commemoration', 'hommage', 'tribute', 'debat', 'debats', 'debate', 'enjeux', 'defis', 'futur', 'avenir', 'challenges', 'pluridisciplinaire', 'recherche', 'research', 'universite', 'university', 'actualite', 'agenda']);
// Termes trop larges pour être proposés, même comme « plus large » (ils ramènent une part de l'agenda sans rapport).
const TROP_LARGES = new Set(['france', 'etat', 'etats', 'europe', 'monde', 'world', 'histoire', 'history', 'societe', 'society', 'politique',
  'politics', 'science', 'sciences', 'culture', 'patrimoine', 'nature', 'environnement', 'environment', 'education', 'femmes', 'women', 'hommes',
  'ville', 'villes', 'territoire', 'territoires', 'droit', 'law', 'art', 'arts', 'sante', 'health', 'economie', 'economics', 'litterature',
  'literature', 'philosophie', 'philosophy', 'sociologie', 'sociology', 'lettres', 'numerique', 'digital', 'ia', 'ai', 'intelligence artificielle',
  'artificial intelligence', 'langue', 'langues', 'language', 'languages', 'medecine', 'medicine', 'physique', 'physics', 'mathematiques',
  'mathematics', 'informatique', 'computer science', 'biologie', 'biology', 'chimie', 'chemistry', 'geographie', 'geography', 'linguistique',
  'linguistics', 'anthropologie', 'anthropology', 'archeologie', 'archaeology', 'psychologie', 'psychology', 'theologie', 'religion', 'genre',
  'gender', 'memoire', 'memory', 'pouvoir', 'power', 'image', 'images', 'texte', 'textes', 'methode', 'methodes', 'methods', 'temps', 'espace']);
// Un terme qui contient un mot de format (« Physical Chemistry Seminar », « séminaire hybride », « Invited Speaker »).
const FORMAT_DEDANS = /\b(seminaire|seminaires|seminar|seminars|seminario|session|sessions|speaker|speakers|lecture|lectures|conference|conferences|colloque|workshop|webinaire|webinar|journee|journees|soiree|master|masters|licence|doctorat|doctoral|doctorale|phd|hdr|soutenance|appel|call|cfp|cycle|programme|program|inscription|registration|edition|numero|issue|volume|revue|hybride|hybrid|online|visio|keynote|meeting|rencontre|rencontres|exposition|exhibition|projection|festival|visite|atelier|ateliers|prix|award|bourse|fellowship|challenge|challenges|regards croises)\b/;
const INSTITUTION = /^(centre|center|centro|institut|institute|istituto|instituto|universite|university|universitat|universita|universidad|laboratoire|laboratory|lab|ecole|school|society|societe|societa|sociedad|association|associazione|musee|museum|museo|fondation|foundation|fondazione|fundacion|departement|department|dipartimento|faculte|faculty|maison des|msh|cnrs|ehess|umr|equipe|groupe de recherche|research group|chaire|chair|programme|program|projet|project|network|reseau|bibliotheque|library|archives nationales|college de france)\b/;
const MAX_MOTS = 5;

export function indexer(d: Donnees): Index {
  let x = index.get(d.prep);
  if (x) return x;
  const termes: string[][] = [], df = new Map<string, number>(), ou = new Map<string, number[]>(), brut = new Map<string, string>(), rang = new Map<Prep, number>();
  const parSource = new Map<string, Set<string>>();
  d.prep.forEach((p, i) => {
    rang.set(p, i);
    const vus = new Set<string>();
    for (const th of p.e.themes ?? []) {
      const k = normaliser(th);
      if (!k || vus.has(k)) continue;
      vus.add(k);
      if (!brut.has(k) && th.length <= 80) brut.set(k, th.replace(/\s+/g, ' ').trim());
    }
    for (const et of p.e.etiquettes ?? []) { const k = normaliser(et); if (k) vus.add(k); }
    const l = [...vus];
    termes.push(l);
    for (const k of l) {
      df.set(k, (df.get(k) ?? 0) + 1);
      const o = ou.get(k);
      if (!o) ou.set(k, [i]); else if (o.length < 12) o.push(i);
      const ps = parSource.get(k);
      if (!ps) parSource.set(k, new Set([p.e.source ?? ''])); else if (ps.size < 3) ps.add(p.e.source ?? '');
    }
  });
  const sources = new Map<string, number>();
  for (const [k, v] of parSource) sources.set(k, v.size);
  const vs = d.prep.map(p => p.vec).filter((v): v is Int8Array => !!v);
  let moyen: Float32Array | null = null;
  if (vs.length) { moyen = new Float32Array(vs[0].length); for (const v of vs) for (let i = 0; i < moyen.length; i++) moyen[i] += v[i] / 127; for (let i = 0; i < moyen.length; i++) moyen[i] /= vs.length; }
  x = { termes, df, ou, brut, rang, sources, moyen };
  index.set(d.prep, x);
  return x;
}

/** Un terme qui peut être proposé comme sujet : ni format, ni institution, ni mot trop général, ni identifiant. */
function proposable(k: string) {
  if (k.length < 4 || k.length > 60) return false;
  const mots = k.split(' ');
  if (mots.length > MAX_MOTS) return false;
  if (FORMATS.has(k) || TROP_LARGES.has(k) || INSTITUTION.test(k) || FORMAT_DEDANS.test(k)) return false;
  if (/\d/.test(k) && !/[a-z]{4}/.test(k)) return false;                 // années, numéros
  if (/\b(19|20)\d\d\b/.test(k)) return false;                           // « colloque 2027 »
  const porteurs = mots.filter(m => m.length > 2 && !motTropGeneral(m));
  if (!porteurs.length) return false;
  if (mots.length === 1 && (motAmbigu(k) || k.length < 5)) return false;
  return true;
}

// Forme écrite d'un terme normalisé : retrouvée telle quelle dans le texte d'un événement qui la porte (résumé d'abord, au
// milieu d'une phrase : les majuscules y sont celles d'un nom propre ; puis mot-clé de source ; puis titre, en minuscules
// sauf les sigles). Un terme qu'aucun texte ne contient d'un seul tenant n'est pas proposé (sa forme écrite serait devinée).
const MOT = /[\p{L}\p{N}]+/gu;
function formesDans(texte: string, k: string): { forme: string; debut: boolean }[] {
  const res: { forme: string; debut: boolean }[] = [];
  if (!texte) return res;
  const cible = k.split(' ');
  const jetons: { n: string; a: number; b: number }[] = [];
  for (const m of texte.matchAll(MOT)) {
    const n = normaliser(m[0]);
    if (!n) continue;
    // normaliser peut découper un jeton (« œuvre ») : chaque morceau garde les bornes du jeton entier.
    for (const part of n.split(' ')) jetons.push({ n: part, a: m.index!, b: m.index! + m[0].length });
  }
  for (let i = 0; i + cible.length <= jetons.length; i++) {
    let ok = true;
    for (let j = 0; j < cible.length; j++) if (jetons[i + j].n !== cible[j]) { ok = false; break; }
    if (!ok) continue;
    const a = jetons[i].a, b = jetons[i + cible.length - 1].b;
    const avant = texte.slice(Math.max(0, a - 3), a);
    res.push({ forme: texte.slice(a, b), debut: a === 0 || /[.!?:]\s*$/.test(avant) || /\n\s*$/.test(avant) });
  }
  return res;
}
// Seule la majuscule d'un mot ordinaire (« Histoire », pas « XXe » ni « CNRS ») est retirée.
const premiereMinuscule = (s: string) => { const w = s.split(/\s+/)[0]; return /^\p{Lu}[\p{Ll}'’-]*$/u.test(w) && w.length > 1 ? s.charAt(0).toLocaleLowerCase('fr') + s.slice(1) : s; };
function formeEcrite(d: Donnees, ix: Index, k: string): { t: string; langue: string } | null {
  const ids = ix.ou.get(k) ?? [];
  const milieu = new Map<string, number>(), debut = new Map<string, number>(), titres = new Map<string, number>();
  const langues = new Map<string, number>();
  for (const i of ids) {
    const e = d.prep[i].e;
    for (const f of formesDans(e.resume, k)) { const m = f.debut ? debut : milieu; m.set(f.forme, (m.get(f.forme) ?? 0) + 1); langues.set(e.langue ?? '', (langues.get(e.langue ?? '') ?? 0) + 1); }
    for (const f of formesDans(e.titre, k)) { titres.set(f.forme, (titres.get(f.forme) ?? 0) + 1); langues.set(e.langue ?? '', (langues.get(e.langue ?? '') ?? 0) + 1); }
  }
  const meilleure = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
  const langue = [...langues.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  const m = meilleure(milieu);
  if (m) return { t: m, langue };
  const th = ix.brut.get(k);
  if (th) return { t: premiereMinuscule(th), langue };
  const db = meilleure(debut);
  if (db) return { t: premiereMinuscule(db), langue };
  const ti = meilleure(titres);
  if (ti) return { t: ti, langue };
  return null;
}

/** Événements que le sujet ramène : correspondance de la liste, plus les jugés pertinents, moins les jugés hors sujet. */
export function evenementsDe(d: Donnees, s: Sujet, contexte: string): Set<Prep> {
  const r = new Set<Prep>();
  const jug = d.jugements;
  let verdicts: Map<string, { v: string }> | undefined;
  if (jug) for (const k of clesDeRepli(jug, s, s.domaine ? '' : contexte)) { const m = jug.get(k); if (m?.size) { verdicts = m; break; } }
  for (const x of d.prep) {
    const v = verdicts?.get(x.e.id)?.v;
    if (v === 'H') continue;
    if (v === 'P' || correspond(s, x.champs)) r.add(x);
  }
  return r;
}
const memoCompte = new WeakMap<object, Map<string, Set<Prep>>>();
/** Ce que ramènerait un terme ajouté comme sujet : même correspondance que la liste. Gardé pour la vie des données. */
function ramene(d: Donnees, terme: string): Set<Prep> {
  let m = memoCompte.get(d.prep);
  if (!m) { m = new Map(); memoCompte.set(d.prep, m); }
  const k = normaliser(terme);
  let r = m.get(k);
  if (!r) {
    const s = construireSujet(terme);
    r = new Set(d.prep.filter(x => correspond(s, x.champs)));
    if (m.size > 4000) m.clear();
    m.set(k, r);
  }
  return r;
}
const contient = (grand: string, petit: string) => (' ' + grand + ' ').includes(' ' + petit + ' ');


/** Les termes posés sur un ensemble d'événements, classés par fréquence dans l'ensemble pondérée par la rareté dans l'agenda.
 *  Un terme doit revenir sur deux événements au moins : sur un seul, c'est le hasard d'une annonce, pas un voisinage. */
function termesDe(ix: Index, evs: Iterable<Prep>, n: number, total: number) {
  const c = new Map<string, number>();
  for (const x of evs) for (const k of ix.termes[ix.rang.get(x)!] ?? []) c.set(k, (c.get(k) ?? 0) + 1);
  return [...c.entries()].filter(([k, v]) => v >= 2 && proposable(k) && (ix.sources.get(k) ?? 0) >= 2 && (ix.df.get(k) ?? 0) <= total * 0.04)
    .map(([k, v]) => ({ k, score: (v / n) * Math.log(total / (ix.df.get(k) ?? 1)) }))
    .sort((a, b) => b.score - a.score || a.k.localeCompare(b.k));
}

/** Empreinte d'un sujet : celle que la tâche des empreintes a calculée, sinon la moyenne de celles de ses événements. */
export function empreinte(s: Sujet, siens: Set<Prep>): Float32Array | null {
  if (s.vec) return s.vec;
  const vs = [...siens].map(x => x.vec).filter((v): v is Int8Array => !!v);
  if (vs.length < 2) return null;
  return moyenne(vs);
}
function moyenne(vs: Int8Array[]): Float32Array {
  const m = new Float32Array(vs[0].length);
  for (const v of vs) for (let i = 0; i < m.length; i++) m[i] += v[i] / 127;
  let l = 0; for (let i = 0; i < m.length; i++) l += m[i] * m[i];
  l = Math.sqrt(l) || 1; for (let i = 0; i < m.length; i++) m[i] /= l;
  return m;
}
export const cos = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
/** Empreinte moyenne et centrée des événements qui portent un terme (au plus 12), gardée pour la vie des données. */
const memoTerme = new WeakMap<object, Map<string, Float32Array | null>>();
export function empreinteTerme(d: Donnees, ix: Index, k: string) {
  let m = memoTerme.get(d.prep);
  if (!m) { m = new Map(); memoTerme.set(d.prep, m); }
  if (!m.has(k)) {
    // Gardée déjà centrée (voir centrer) : c'est la seule forme dont on se sert.
    const vs = (ix.ou.get(k) ?? []).map(i => d.prep[i].vec).filter((v): v is Int8Array => !!v);
    m.set(k, vs.length ? centrer(moyenne(vs), ix.moyen) : null);
  }
  return m.get(k)!;
}
/** Vecteur centré sur l'empreinte moyenne de l'agenda, puis normé. Les empreintes e5 sont toutes proches entre elles
 *  (cosinus de 0,84 à 0,91 entre un sujet et n'importe quel terme) : sans ce centrage, « guerre » ou « syndicalisme »
 *  paraissent proches de tout. Mesuré sur 32 paires jugées à la main (tests/suggestions-seuil.ts) : bonnes paires de
 *  0,14 à 0,49, mauvaises de 0,04 à 0,31 en centré, contre un mélange complet entre 0,84 et 0,91 en brut. */
export function centrer(a: Float32Array, moyen: Float32Array | null): Float32Array {
  if (!moyen) return a;
  const r = new Float32Array(a.length); let l = 0;
  for (let i = 0; i < a.length; i++) { r[i] = a[i] - moyen[i]; l += r[i] * r[i]; }
  l = Math.sqrt(l) || 1; for (let i = 0; i < a.length; i++) r[i] /= l;
  return r;
}
/** Seuil de cohérence par le sens entre un sujet et un terme proposé (cosinus centré, voir centrer). À 0,20 : 15 bonnes
 *  paires sur 16 gardées, 5 mauvaises sur 16 (contre 16 sur 16 sans seuil). */
export const COHERENCE = 0.2;
export const SENS_MIN = 0.25;

/** Ce que chaque sujet fait remonter, gardé d'un appel à l'autre (la saisie ajoute un sujet à la fois). */
type Analyse = { evs: Set<Prep>; souvent: string[]; sens: string[]; vec: Float32Array | null };
// Clé texte (et non l'objet Sujet) : chaque requête reconstruit ses sujets, l'analyse d'un sujet déjà vu sert d'un appel
// à l'autre et d'un compte à l'autre (rien de personnel dedans : le sujet, ses termes, les disciplines déclarées).
const memoAnalyse = new WeakMap<object, Map<string, Analyse>>();
function analyser(d: Donnees, ix: Index, s: Sujet, contexte: string): Analyse {
  let m = memoAnalyse.get(d.prep);
  if (!m) { m = new Map(); memoAnalyse.set(d.prep, m); }
  const cle = [s.domaine ? 'd' : 's', s.mot, s.termes.map(t => t.n).join(','), s.proches.map(p => p.n).join(','), s.domaine ? '' : contexte, s.vec ? 'v' : ''].join('|');
  let a = m.get(cle);
  if (a) return a;
  const total = d.prep.length;
  const evs = evenementsDe(d, s, contexte);
  const brut = empreinte(s, evs);
  const vec = brut ? centrer(brut, ix.moyen) : null;
  const coherent = (k: string) => { if (!vec) return true; const v = empreinteTerme(d, ix, k); return !v || cos(vec, v) >= COHERENCE; };
  // Les mêmes événements : seulement si le sujet en ramène assez pour qu'un voisinage veuille dire quelque chose.
  const souvent = evs.size >= 3 ? termesDe(ix, evs, evs.size, total).map(t => t.k).filter(coherent) : [];
  // Par le sens, sans événement commun : barre plus haute (SENS_MIN), le terme n'a que l'empreinte pour lui.
  const sens = vec ? parLeSens(d, ix, s, evs, vec, total).filter(k => { const v = empreinteTerme(d, ix, k); return !!v && cos(vec, v) >= SENS_MIN; }) : [];
  a = { evs, souvent, sens, vec };
  if (m.size > 3000) m.clear();
  m.set(cle, a);
  return a;
}
export type Entree = {
  /** Sujets dans l'ordre de saisie (le dernier est celui qu'on vient d'ajouter) ; domaines déclarés. */
  sujets: Sujet[];
  domaines: Sujet[];
  disciplines: string;
  /** Langue de l'interface : un terme et sa traduction ne sont proposés qu'une fois, dans cette langue de préférence. */
  langue: string;
  /** Termes que la personne a retirés pendant la saisie : jamais reproposés. */
  refuses?: string[];
  /** Ponts déjà calculés pour ses sujets (table ponts), et sujets suivis par plusieurs comptes (si la fonction existe). */
  ponts?: { mot_source: string; discipline: string; equivalent: string }[];
  partages?: { avec: string; mot: string }[];
  /** Sujet de départ des suggestions (le dernier ajouté) ; à défaut, le dernier de la liste. */
  dernier?: string;
};


/** Suggestions pour la saisie en cours, regroupées par provenance. Rien n'est proposé sans au moins un événement à venir. */
export function suggerer(d: Donnees, x: Entree, max = 12): Groupe[] {
  const ix = indexer(d);
  const total = d.prep.length;
  if (!total) return [];
  const contexte = contexteDisciplines(x.disciplines);
  const trad = traductionsConnues(d);
  const tous = [...x.sujets, ...x.domaines];
  if (!tous.length) return [];
  // Ce qui est déjà là (sujets, domaines, leurs traductions connues, termes refusés) n'est jamais reproposé.
  const pris = new Set<string>();
  for (const s of tous) { for (const t of s.termes) pris.add(t.n); const k = normaliser(s.mot); pris.add(k); const t = trad.get(k); if (t) pris.add(t); }
  for (const r of x.refuses ?? []) { const k = normaliser(r); pris.add(k); const t = trad.get(k); if (t) pris.add(t); }

  const cleDernier = x.dernier ? normaliser(x.dernier) : '';
  const depart = tous.find(s => normaliser(s.mot) === cleDernier) ?? x.sujets[x.sujets.length - 1] ?? x.domaines[x.domaines.length - 1];
  const an = new Map<Sujet, Analyse>();
  for (const s of tous) an.set(s, analyser(d, ix, s, contexte));

  const vus = new Set<string>();   // clés normalisées déjà placées : une suggestion n'apparaît qu'une fois
  const formes = new Map<string, { t: string; langue: string } | null>();
  const forme = (k: string) => { if (!formes.has(k)) formes.set(k, formeEcrite(d, ix, k)); return formes.get(k)!; };
  // Deux termes qui ramènent exactement les mêmes événements (une traduction que les étiquettes n'ont pas appariée, un
  // synonyme) disent la même chose à la liste : un seul est proposé. Les sujets déjà choisis comptent aussi.
  const ensembles: Set<Prep>[] = [];
  for (const s of tous) ensembles.push(ramene(d, s.mot));
  const memes = (r: Set<Prep>) => ensembles.some(e => e.size === r.size && [...r].every(x => e.has(x)));
  // Un terme et sa traduction : un seul des deux, de préférence celui dont la forme écrite vient de la langue de l'interface.
  const garder = (k: string): Suggestion | null => {
    if (vus.has(k) || pris.has(k) || !proposable(k) || (ix.sources.get(k) ?? 0) < 2) return null;
    const j = trad.get(k);
    if (j && (vus.has(j) || pris.has(j))) return null;
    let cle = k, f = forme(k);
    if (j && proposable(j)) {
      const fj = forme(j);
      if (fj && (!f || (fj.langue === x.langue && f.langue !== x.langue))) { cle = j; f = fj; }
    }
    if (!f) return null;
    const r = ramene(d, f.t);
    if (!r.size || memes(r)) return null;
    vus.add(k); vus.add(cle); if (j) vus.add(j);
    ensembles.push(r);
    return { t: f.t, n: r.size };
  };
  // Au plus 4 essais par place : chaque essai compte les événements du terme sur tout l'agenda (correspond).
  const prendre = (cles: string[], n: number) => {
    const out: Suggestion[] = [];
    let essais = 0;
    for (const k of cles) {
      if (out.length >= n || essais >= n * 4) break;
      if (vus.has(k) || pris.has(k)) continue;
      essais++;
      const s = garder(k); if (s) out.push(s);
    }
    return out;
  };
  const libre = (t: string, note?: string): Suggestion | null => {
    const k = normaliser(t);
    if (vus.has(k) || pris.has(k)) return null;
    const r = ramene(d, t);
    if (!r.size || memes(r)) return null;
    vus.add(k); ensembles.push(r);
    return { t, n: r.size, ...(note ? { note } : {}) };
  };
  const groupes: Groupe[] = [];
  const ajouter = (cle: Provenance, pour: string, items: Suggestion[]) => { if (items.length) groupes.push({ cle, pour, items }); };

  // 1. Va avec plusieurs de tes sujets : un terme que deux sujets ou domaines au moins font remonter.
  if (tous.length >= 2) {
    const qui = new Map<string, string[]>();
    for (const s of tous) {
      const a = an.get(s)!;
      for (const k of new Set([...a.souvent.slice(0, 40), ...a.sens.slice(0, 20)])) { const q = qui.get(k) ?? []; q.push(s.mot); qui.set(k, q); }
    }
    const cles = [...qui.entries()].filter(([, q]) => q.length >= 2).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([k]) => k);
    const items: Suggestion[] = [];
    for (const k of cles) {
      if (items.length >= 3) break;
      const s = garder(k);
      if (s) items.push({ ...s, note: qui.get(k)!.slice(0, 2).join(' + ') });
    }
    ajouter('plusieurs', '', items);
  }
  // Suggestions propres à un sujet de départ. Un sujet tout neuf qui ne ramène encore presque rien (aucun voisinage, pas
  // d'empreinte) n'en donne aucune : on passe alors au sujet ajouté juste avant, pour ne jamais laisser le bloc vide.
  const pourSujet = (depart: Sujet) => {
    const a0 = an.get(depart)!;
    const kd = normaliser(depart.mot), motsDepart = kd.split(' ');
    const porteursDepart = motsDepart.filter(m => m.length > 2 && !motTropGeneral(m));
    // 2. Souvent dans les mêmes événements.
    ajouter('souvent', depart.mot, prendre(a0.souvent, 4));
    // 3. Proche par le sens, d'une autre sphère (aucun mot commun avec le sujet).
    ajouter('sens', depart.mot, prendre(a0.sens, 3));
    // 4. Plus large : une partie du sujet qui ramène davantage, ou un terme posé sur au moins 60 % de ses événements et
    //    au moins trois fois plus répandu que lui. Rien pour un domaine (il est déjà large).
    if (!depart.domaine) {
      const n0 = a0.evs.size;
      const parties: string[] = [];
      for (let l = motsDepart.length - 1; l >= 1; l--) for (let a = 0; a + l <= motsDepart.length; a++) parties.push(motsDepart.slice(a, a + l).join(' '));
      const c = new Map<string, number>();
      for (const e of a0.evs) for (const k of ix.termes[ix.rang.get(e)!] ?? []) c.set(k, (c.get(k) ?? 0) + 1);
      const plusFournies = parties.filter(k => (ix.df.get(k) ?? 0) > Math.max(n0, 1) && (ix.df.get(k) ?? 0) <= total * 0.08 && (c.get(k) ?? 0) >= 1);
      const englobants = [...c.entries()].filter(([k, v]) => n0 >= 3 && v >= n0 * 0.6 && (ix.df.get(k) ?? 0) >= 3 * n0 && (ix.df.get(k) ?? 0) <= total * 0.08)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
      ajouter('large', depart.mot, prendre([...plusFournies, ...englobants], 2));
    }
    // 5. Plus précis : un terme de l'agenda qui contient tous les mots du sujet et le précise ; pour un domaine, les termes
    //    les plus caractéristiques de ses événements.
    const precis = depart.domaine ? [] : [...ix.df.keys()]
      .filter(k => k !== kd && porteursDepart.length > 0 && k.split(' ').length > motsDepart.length && porteursDepart.every(m => contient(k, m)))
      .sort((a, b) => (ix.df.get(b) ?? 0) - (ix.df.get(a) ?? 0) || a.localeCompare(b));
    ajouter('precis', depart.mot, prendre(precis, 3));
    // 6. Un pont vers une autre discipline : ponts déjà calculés pour ce sujet, qui ramènent au moins un événement.
    const pontItems: Suggestion[] = [];
    for (const p of (x.ponts ?? []).filter(p => normaliser(p.mot_source) === kd)) {
      if (pontItems.length >= 3) break;
      const s = libre(p.equivalent, p.discipline);
      if (s) pontItems.push(s);
    }
    ajouter('pont', depart.mot, pontItems);
    // 7. Suivis aussi par d'autres chercheurs avec ce sujet (au moins trois comptes, sans nom ni compte ; fonction 057).
    const partageItems: Suggestion[] = [];
    for (const p of (x.partages ?? []).filter(p => normaliser(p.avec) === kd)) {
      if (partageItems.length >= 3) break;
      const s = libre(p.mot);
      if (s) partageItems.push(s);
    }
    ajouter('partage', depart.mot, partageItems);
  };
  const avant = groupes.length;
  const ordre = [depart, ...[...x.sujets].reverse(), ...[...x.domaines].reverse()].filter((s, i, l) => l.indexOf(s) === i);
  for (const s of ordre) { pourSujet(s); if (groupes.length > avant) break; }
  // Au plus max suggestions en tout, dans l'ordre des groupes (chaque groupe gardé garde au moins sa première).
  let reste = max;
  const out: Groupe[] = [];
  for (const g of groupes) { if (reste <= 0) break; const items = g.items.slice(0, Math.min(g.items.length, reste)); reste -= items.length; out.push({ ...g, items }); }
  return out;
}

/** Termes des 40 événements les plus proches du sujet par le sens qu'il ne ramène pas lui-même, sans mot porteur commun
 *  avec lui (l'autre sphère). */
function parLeSens(d: Donnees, ix: Index, s: Sujet, siens: Set<Prep>, vec: Float32Array, total: number): string[] {
  const proches: { x: Prep; sim: number }[] = [];
  for (const x of d.prep) {
    if (!x.vec || siens.has(x)) continue;
    let sim = 0; for (let i = 0; i < x.vec.length; i++) sim += x.vec[i] * vec[i];   // vec centré : rang par le sens propre
    proches.push({ x, sim });
  }
  proches.sort((a, b) => b.sim - a.sim);
  const voisins = proches.slice(0, 40).map(p => p.x);
  const debuts = new Set(normaliser(s.mot).split(' ').filter(m => m.length > 3).map(m => m.slice(0, 5)));
  return termesDe(ix, voisins, voisins.length, total).map(t => t.k).filter(k => !k.split(' ').some(m => debuts.has(m.slice(0, 5))));
}
