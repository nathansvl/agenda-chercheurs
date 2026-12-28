// Tri des événements pour une personne : explicable (F6), sans appel à un modèle au moment de l'affichage.
// Les sujets sont comparés avec leurs équivalents (synonymes, traductions) posés par Sonnet 5.5 à l'enregistrement,
// et au TEXTE VISIBLE des événements. La raison affichée est toujours le mot de la personne.
// Une seule fonction de correspondance sert partout : la liste, les compteurs des réglages, le compteur en direct
// pendant la saisie et les sujets voisins proposés (F02 : un compteur compte exactement ce que la liste montre).
import type pg from 'pg';
import { etatInstance } from './chaud';
import type { Profil } from './profil';
import { distanceKm, tempsEstime, cercle, cotePays } from './lieux';
import { langueEvenement } from './nettoyage';
// Tests à l'aveugle T8 et T9 (01/12/2026) : familles de sujets écrites à la main (études animales, histoire rurale).
import FAMILLES from '../data/familles-sujets.json';
import POSTES_REF from '../data/postes.json';
import { instantane, aVenir, instantaneEncoreValable, type Instantane } from './instantane';
import { etatPrepare, attendreEtat, indexFournis, type EtatPrepare } from './etat-prepare';
import { espaceCourant } from './espace';
import { horsRecherche } from './hors-recherche';
import { marquer } from './chrono';
import { proximiteEntre, sousChampsProfil, sousChampsEvenement, amorcerSousChamps, PALIERS } from './proximite';
import { rapprocheur, amorcerTextesLabo } from './labo';

/** ou 'juge' : jugement de pertinence mis en commun (036) ; juge et juge_en portent sa raison courte, voisin le dit « voisin ». */
export type Raison = { genre: 'mot' | 'personne' | 'pont' | 'labo'; libelle: string; jv?: 'P' | 'V'; mention?: boolean; source?: string; discipline?: string; terme?: string;
  /** E11 : pont ajouté à un événement déjà dans la liste pour une autre raison (son texte porte l'équivalent du pont). */
  aussi?: boolean; ou?: 'titre' | 'resume' | 'mots_cles' | 'sens' | 'juge' | 'etiquettes'; domaine?: boolean; proche?: boolean; famille?: boolean; juge?: string; juge_en?: string; voisin?: boolean };
export type Evenement = {
  id: string; titre: string; type: string; date_debut: string; heure_debut: string; heure_fin: string; date_fin: string | null;
  date_limite: string | null; lieu: string; ville: string; pays: string; lat: number | null; lon: number | null; en_ligne: boolean;
  intervenants: string; resume: string; themes: string[]; disciplines: string[]; acces: string; lien: string; verifie_le: string | null;
  etiquettes: string[]; langue?: string; seances: string[]; prix: string; gratuit: boolean | null; jauge: string; visio: boolean | null; source: string;
  /** 14/12/2026 (migration 061) : la source dit l'événement ouvert ou validé en formation continue ; absent ou null : rien dit. */
  formation_continue?: boolean | null;
  /** 15/12/2026 (migration 062) : œuvre (film, exposition, spectacle, ciné-débat) ; absent ou null : événement ordinaire. */
  oeuvre?: string | null;
  /** 14/12/2026 (migration 063) : annoncé par une source fermée (liste de diffusion, site réservé aux membres) : son nom,
   *  'liste' ou 'compte', et sa page d'inscription publique. Absents : source ouverte. */
  annonce_par?: string; annonce_genre?: string; annonce_inscription?: string;
  /** 21/12/2026 (E6, migration 065) : faits relevés par règles dans la page source (src/lib/faits-pratiques.ts) ; l'heure et
   *  le prix sont déjà fusionnés dans heure_debut, heure_fin, prix et gratuit. Absent : rien de plus. */
  faits?: FaitsFiche | null;
  /** F9 (passe C3, 24/12/2026) : pages des fiches d'un même événement regroupées à l'affichage (finaliser). */
  autresLiens?: { lien: string; source: string }[];
};
export type FaitsFiche = { inscription?: 'obligatoire' | 'conseillee' | 'libre'; inscription_lien?: string; visio_lien?: string; journee_debut?: string; journee_fin?: string; journee_lieu?: string;
  /** F3 et F9 (passe C3, 24/12/2026) : clôture des inscriptions, visio sur demande ou envoyée aux inscrits, et pages des autres
   *  sources d'un même événement (fiches fusionnées par collecte/doublons.ts). */
  inscription_avant?: string; visio_demande?: 'demande' | 'inscription'; visio_contact?: string; autres_liens?: { lien: string; source: string }[] };
/** Œuvre culturelle (062) : rangée dans « À voir aussi », jamais dans les bandes des sujets. */
export const estOeuvre = (e: { oeuvre?: string | null }) => !!e.oeuvre;
/** Ciné-débat avec un intervenant nommé : passe devant dans « À voir aussi ». */
export const debatNomme = (e: Evenement) => (e.oeuvre ?? '').startsWith('debat:') && !!(e.intervenants ?? '').trim();
/** Un appel à contributions pour une revue (pas de colloque derrière). */
export const estRevue = (e: Evenement) => (e.type === 'appel') && /(revue|journal|numéro|numero|dossier thématique|special issue|themed collection|varia|ouvrage collectif)/i.test(`${e.titre} ${e.resume}`);
export type Zone = 'proche' | 'ailleurs' | 'loin' | 'sans_lieu';
/** Pourquoi un événement qui correspond aux sujets n'est pas dans la liste (vue « relâchée » seulement). */
export type Motif = 'type' | 'format' | 'gratuit' | 'ecarte' | 'trajet';
/** voisin : l'événement n'entre que par des sujets jugés « voisins » (rubrique « Sujets voisins », après la liste). */
export type Trie = Evenement & { score: number; raisons: Raison[]; minutes: number | null; minutesMax: number | null; avion?: boolean; zone: Zone; exceptionnel: boolean; cercle: string; avis: string | null; prochaine: string; motifs?: Motif[]; voisin?: boolean; coeur?: boolean;
  /** D4 (22/12/2026) : lointain d'un seul jour dont on ne peut pas rentrer le soir même (retourPossible) ; jamais montré d'office. */
  sansRetour?: boolean;
  /** Choix du classement par Opus (A1, src/lib/classement.ts) : rang dans sa bande et ligne « pourquoi pour toi ». */
  choix?: { rang: number; pourquoi: string; bande?: 'coeur' | 'cote' };
  /** K5 (28/12/2026, décision de Nathan, option c) : premier choix « au cœur » d'Opus resté au-delà de la tolérance des
   *  lointains (Zürich à 4 h 45 pour 2 h réglées) ; montré d'office en tête de « À plus de N h », sans dépliage. */
  vedetteLoin?: boolean;
  /** P7-01 : vu par le classement sans être retenu ; gardé dans la bande « À côté » (« Autres événements de tes sujets »). */
  nonRetenu?: boolean;
  /** P1 (K16, éteint) : note d'Opus de 0 à 3 sur toute la présélection (classement.ts, consignesNotation). */
  noteOpus?: number;
  /** LOG01 (revue du 14/12/2026) : événement de son laboratoire, sans aucun de ses sujets, au-delà des 10 prochains montrés
   *  dans « De ton laboratoire » : hors de la liste, donc hors de tous les compteurs (marquerLaboHorsListe). */
  horsListe?: boolean };

export const normaliser = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
/** normaliser() gardé en mémoire, pour les textes courts relus à chaque événement (équivalents des ponts). */
const normalisesCourts = new Map<string, string>();
const normaliserCourt = (s: string) => {
  let n = normalisesCourts.get(s);
  if (n === undefined) { if (normalisesCourts.size > 5000) normalisesCourts.clear(); n = normaliser(s); normalisesCourts.set(s, n); }
  return n;
};
// 08/12/2026 (lenteur de /agenda) : un texte qui ne contient pas le terme du tout ne le contient pas entre espaces ; ce test
// simple évite de recopier deux fois chaque texte long (même réponse).
const dans = (texte: string, terme: string) => terme.length > 1 && texte.includes(terme) && (' ' + texte + ' ').includes(' ' + terme + ' ');

function levenshtein(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
// Lenteur de /agenda (08/12/2026, mesuré : 12,6 s sur 23 d'un premier /agenda à froid pour un profil qui suit des
// personnes, ETAT-DE-L-ART.md « Premier /agenda à froid : le tri des personnes suivies ») : chaque personne suivie ou
// évitée renormalisait le titre et le résumé de chacun des 10 500 événements et calculait une distance d'édition pour
// chacun de leurs mots, à chaque tri. Même test, mêmes réponses, mais :
// - chaque texte n'est normalisé et découpé qu'une fois par instance (motsDe), avec l'ensemble de ses mots ;
// - pour un nom de famille cherché, les mots qui lui sont proches (procheFamille) sont relevés une fois dans le
//   vocabulaire de tous les textes déjà vus (prochesDe) ; un texte qui n'en contient aucun ne peut pas citer la personne,
//   et seul un texte qui en contient un passe par le test complet (nomDansMots, inchangé).
const procheFamille = (m: string, c: string) => m === c || (c.length > 6 && levenshtein(m, c) <= 1) || (c.length > 8 && levenshtein(m, c) <= 2);
const proche = (m: string, c: string) => m === c || (c.length > 4 && levenshtein(m, c) <= 1) || (c.length > 7 && levenshtein(m, c) <= 2);
type Mots = { liste: string[]; ens: Set<string> };
let motsNormalises = new Map<string, Mots>();
let vocabulaire: string[] = [];
let vocabulaireVu = new Set<string>();
let prochesMemo = new Map<string, { jusqua: number; ens: Set<string> }>();
// Mots gardés par événement (personneDans) ; vidés avec le vocabulaire, dont dépend le préfiltre.
let motsEvenements = new WeakMap<object, { inter: Mots; texte: Mots }>();
let generationMots = 0;
const motsDe = (texte: string): Mots => {
  let m = motsNormalises.get(texte);
  if (m) return m;
  if (motsNormalises.size > 60_000 || vocabulaire.length > 400_000) {
    motsNormalises = new Map(); vocabulaire = []; vocabulaireVu = new Set(); prochesMemo = new Map(); motsEvenements = new WeakMap(); generationMots++;
  }
  const liste = normaliser(texte).split(' ');
  m = { liste, ens: new Set(liste) };
  for (const w of m.ens) if (!vocabulaireVu.has(w)) { vocabulaireVu.add(w); vocabulaire.push(w); }
  motsNormalises.set(texte, m);
  return m;
};
/** Mots du vocabulaire proches du nom de famille (procheFamille), complétés par les mots arrivés depuis le dernier appel. */
const prochesDe = (famille: string) => {
  let x = prochesMemo.get(famille);
  if (!x) { if (prochesMemo.size > 2000) prochesMemo.clear(); x = { jusqua: 0, ens: new Set() }; prochesMemo.set(famille, x); }
  for (; x.jusqua < vocabulaire.length; x.jusqua++) {
    const w = vocabulaire[x.jusqua];
    if (Math.abs(w.length - famille.length) <= 2 && procheFamille(w, famille)) x.ens.add(w);
  }
  return x.ens;
};
const chercheMemo = new Map<string, string[]>();
const chercheDe = (nom: string) => {
  let c = chercheMemo.get(nom);
  if (!c) { if (chercheMemo.size > 2000) chercheMemo.clear(); c = normaliser(nom).split(' ').filter(x => x.length > 1); chercheMemo.set(nom, c); }
  return c;
};

/** Un nom suivi (prénom et nom) apparaît-il parmi les intervenants ? Le nom de famille doit y être, le prénom aussi
 *  (ou son initiale). Tolère une faute de frappe. Un nom d'un seul mot ne suffit jamais. */
export function nomPresent(intervenants: string, nom: string) {
  return presentDans(motsDe(intervenants), nom);
}
function presentDans(m: Mots, nom: string) {
  const cherche = chercheDe(nom);
  if (cherche.length < 2) return false;
  let candidat = false;
  for (const w of prochesDe(cherche[cherche.length - 1])) if (m.ens.has(w)) { candidat = true; break; }
  return candidat && nomDansMots(m.liste, nom);
}
/** nomPresent sur les intervenants d'un événement et, avec avecTexte, aussi sur son titre et son résumé (même réponse que
 *  nomPresent(e.intervenants, nom) || nomPresent(`${e.titre} ${e.resume}`, nom)), les mots gardés par événement. */
export function personneDans(e: Evenement, nom: string, avecTexte = false) {
  // 14/12/2026 : préfiltre rangé dans l'agenda préparé au build (prefiltreNoms) ; un événement dont aucun mot n'est proche
  // du nom de famille ne peut pas citer la personne (même condition que presentDans), sans normaliser ses textes.
  const rang = prefiltre?.rang.get(e);
  if (rang !== undefined) {
    const cherche = chercheDe(nom);
    if (cherche.length < 2) return false;
    const c = candidatsNoms(cherche[cherche.length - 1]);
    if (c.inter[rang] === 0 && !(avecTexte && c.texte[rang] === 1)) return false;
  }
  let m = motsEvenements.get(e);
  if (!m) {
    // Si la mémoire des mots a été vidée entre les deux lectures, les mots des intervenants ne sont plus dans le vocabulaire.
    let g; do { g = generationMots; m = { inter: motsDe(e.intervenants), texte: motsDe(`${e.titre} ${e.resume}`) }; } while (g !== generationMots);
    motsEvenements.set(e, m);
  }
  return presentDans(m.inter, nom) || (avecTexte && presentDans(m.texte, nom));
}
/** Préfiltre des noms (14/12/2026, premier tri d'une instance ; ETAT-DE-L-ART.md, « Premier tri d'un profil ») : au premier
 *  tri, personneDans normalisait le titre, le résumé et les intervenants des 9 500 événements (2,8 s sur 7,6 du premier
 *  classement sur un PC chargé). Le build range, pour chaque mot de ces textes (même découpage que motsDe), les événements
 *  qui le contiennent ; l'instance relève les mots proches d'un nom de famille (procheFamille, comme prochesDe) et ne lit en
 *  entier que les événements qui en contiennent un. Réponse identique : sans mot proche, presentDans répond déjà non. */
export type PrefiltreNoms = { vocab: string[]; inter: { debut: Int32Array; post: Int32Array }; texte: { debut: Int32Array; post: Int32Array } };
let prefiltre: { pf: PrefiltreNoms; rang: WeakMap<Evenement, number>; n: number; parLongueur: Map<number, number[]> | null;
  memo: Map<string, { inter: Uint8Array; texte: Uint8Array }> } | null = null;
const textesNoms = (e: Evenement) => [e.intervenants, `${e.titre} ${e.resume}`];
/** Pour collecte/etat-prepare.ts (build). */
export function _prefiltreNomsPourEtat(evs: Evenement[]): PrefiltreNoms {
  const parMot = new Map<string, number>(), vocab: string[] = [];
  const csr = (k: number) => {
    const listes: number[][] = [];
    evs.forEach((e, i) => {
      for (const w of new Set(normaliser(textesNoms(e)[k]).split(' '))) {
        let id = parMot.get(w); if (id === undefined) { id = vocab.length; vocab.push(w); parMot.set(w, id); }
        (listes[id] ??= []).push(i);
      }
    });
    return listes;
  };
  const li = csr(0), lt = csr(1);
  const plat = (l: number[][]) => {
    const debut = new Int32Array(vocab.length + 1);
    for (let id = 0; id < vocab.length; id++) debut[id + 1] = debut[id] + (l[id]?.length ?? 0);
    const post = new Int32Array(debut[vocab.length]);
    for (let id = 0; id < vocab.length; id++) if (l[id]) post.set(l[id], debut[id]);
    return { debut, post };
  };
  return { vocab, inter: plat(li), texte: plat(lt) };
}
function poserPrefiltreNoms(evs: Evenement[], pf: PrefiltreNoms | undefined) {
  if (!pf) { prefiltre = null; return; }
  const rang = new WeakMap<Evenement, number>();
  evs.forEach((e, i) => rang.set(e, i));
  prefiltre = { pf, rang, n: evs.length, parLongueur: null, memo: new Map() };
}
function candidatsNoms(famille: string) {
  const x = prefiltre!;
  let c = x.memo.get(famille);
  if (c) return c;
  if (!x.parLongueur) {
    x.parLongueur = new Map();
    x.pf.vocab.forEach((w, id) => { const l = x.parLongueur!.get(w.length); if (l) l.push(id); else x.parLongueur!.set(w.length, [id]); });
  }
  c = { inter: new Uint8Array(x.n), texte: new Uint8Array(x.n) };
  // procheFamille : égalité stricte jusqu'à 6 lettres, une faute (donc une lettre d'écart de longueur au plus) jusqu'à 8,
  // deux au-delà. Et une distance d'édition d'au plus k laisse au plus 2k lettres de différence entre les deux mots
  // (comptées sans ordre) : un mot plus éloigné est écarté sans calculer la distance. Mêmes mots retenus.
  const k = famille.length > 8 ? 2 : famille.length > 6 ? 1 : 0;
  const compte = new Int16Array(65536);
  for (let i = 0; i < famille.length; i++) compte[famille.charCodeAt(i)]++;
  const ecart = (w: string) => {
    let n = 0;
    for (let i = 0; i < w.length; i++) { if (--compte[w.charCodeAt(i)] < 0) n++; }
    for (let i = 0; i < w.length; i++) compte[w.charCodeAt(i)]++;
    return n + (famille.length - (w.length - n));   // lettres de w en trop + lettres de famille sans pendant
  };
  for (let L = famille.length - k; L <= famille.length + k; L++) for (const id of x.parLongueur.get(L) ?? []) {
    const w = x.pf.vocab[id];
    if (k === 0 ? w !== famille : ecart(w) > 2 * k || !procheFamille(w, famille)) continue;
    for (const [t, cible] of [[x.pf.inter, c.inter], [x.pf.texte, c.texte]] as const) for (let k = t.debut[id]; k < t.debut[id + 1]; k++) cible[t.post[k]] = 1;
  }
  if (x.memo.size > 2000) x.memo.clear();
  x.memo.set(famille, c);
  return c;
}
/** U7 (30/11/2026) : même personne, au sens strict, pour le bouton Suivre : nom de famille identique, et chaque prénom identique
 *  ou réduit à son initiale (« C. Pelluchon »). La tolérance d'une lettre de nomPresent sert au tri, pas à suivre ou ne plus
 *  suivre : « Marie Martine » n'est pas « Marie Martin ». */
export function memeNom(a: string, b: string) {
  const x = normaliser(a).split(' ').filter(Boolean), y = normaliser(b).split(' ').filter(Boolean);
  if (x.length < 2 || y.length < 2 || x[x.length - 1] !== y[y.length - 1]) return false;
  const px = x.slice(0, -1), py = y.slice(0, -1);
  const court = px.length <= py.length ? px : py, long = court === px ? py : px;
  return court.every((p, i) => long[i] !== undefined && (long[i] === p || (p.length === 1 && long[i][0] === p) || (long[i].length === 1 && p[0] === long[i])));
}
/** Même test sur des intervenants déjà normalisés et découpés (compteur des personnes suivies, R40). */
function nomDansMots(mots: string[], nom: string) {
  const cherche = chercheDe(nom);
  if (cherche.length < 2) return false;
  const famille = cherche[cherche.length - 1], prenoms = cherche.slice(0, -1);
  for (let i = 0; i < mots.length; i++) {
    // P8-04 (passe 8, 02/12/2026) : des conférences sans rapport rattachées à Hasok Chang (« H. Zhang », « H. Chan ») : un
    // nom de famille court se lit tel quel, la faute de frappe tolérée seulement au-delà de 6 lettres, et un prénom réduit
    // à son initiale ne vaut que devant le nom de famille exact.
    const exact = mots[i] === famille;
    if (!exact && !procheFamille(mots[i], famille)) continue;
    const avant = mots.slice(Math.max(0, i - 3), i);
    if (prenoms.every(p => avant.some(m => proche(m, p) || (exact && m.length === 1 && m === p[0])))) return true;
  }
  return false;
}
export const nomTropVague = (nom: string) => normaliser(nom).split(' ').filter(x => x.length > 1).length < 2;

// R36 (30/11/2026) : la date du jour est celle de Paris, pas celle d'UTC. Sur Vercel, entre minuit et 1 h (2 h en été),
// toISOString() donnait encore la veille : les événements finis la veille restaient affichés. Une seule fonction pour tout le site.
const JOUR_PARIS = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
export const aujourdhui = () => JOUR_PARIS.format(new Date());
/** Date ISO (AAAA-MM-JJ) décalée de n jours, calculée sur le calendrier, sans fuseau. */
export const jourPlus = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Un appel ou un financement avec une date limite : il se range par cette date (« À préparer »). */
export const estEcheance = (e: Evenement) => (e.type === 'appel' || e.type === 'financement') && !!e.date_limite;
/** Ce que la LISTE montre : tout sauf la zone « loin », plus les interventions des personnes suivies où qu'elles soient
 *  (hors échéances). Seule définition, reprise par la page Agenda, les pastilles et les compteurs (F02). */
export const dansLaListe = (e: Trie) => !appelMasque(e) && !e.horsListe && (e.zone !== 'loin' || loinAuCoeur(e) || appelLoinAuCoeur(e));
/** P9-07 (passe 9, 03/12/2026) : un lointain montré d'office, dans la section « À plus de N h », sans rien cocher : au cœur
 *  des sujets (A2 ou choix d'Opus) ou intervention d'une personne suivie, jamais un appel (il n'était montré nulle part mais
 *  compté dans la liste : « 5 événements » annoncés pour 1 montré, P10). Seule définition, reprise par la liste, la section et
 *  les compteurs ; tout autre lointain est l'un des « autres » qu'ajoute la commande unique. */
/** Ce que la case « Inclure les événements à plus de N h » ajoute à la liste (agenda.astro, loinListe) ; même test pour le
 *  nombre « plus loin » d'un sujet (D8). */
export const estLointain = (e: Trie) => e.zone === 'loin' && !loinAuCoeur(e) && !appelLoinAuCoeur(e) && !appelMasque(e);
/** E4 (passe C2, 21/12/2026) : « avec un trajet exceptionnel plafonné à 3 h, je vois encore Metz (5 h 35), Caen (7 h 15) »
 *  (Z1), « Lille 3 h 10 un mercredi à 19 h » (Z6). Tout choix d'Opus au-delà du trajet était montré d'office, à n'importe
 *  quelle distance, même « à côté ». Montré d'office désormais : une personne suivie, ou un événement au cœur des sujets
 *  (coeur, posé par le tri : note A2 au cœur ou choix « au cœur » d'Opus) dans la limite exceptionnelle (limiteExceptionnelle),
 *  sans avion. Le reste est l'un des « autres » qu'ajoute la commande unique. */
export const loinAuCoeur = (e: Trie) => e.zone === 'loin' && !estEcheance(e) && (!!e.coeur || e.raisons.some(r => r.genre === 'personne'));
/** E4 (C2, Z4) : l'appel du congrès AAEA, au cœur des sujets, n'était que parmi les lointains ; un appel ne demande aucun
 *  déplacement immédiat. Un appel ou un financement au cœur des sujets (coeur) va dans « À préparer », quelle que soit la
 *  distance. */
// F6 (passe C3, Z4-08, 24/12/2026) : « l'appel AFSE 2027 (15 février) est caché derrière "Afficher aussi les 12 autres
// événements à plus de 2 h". Un appel à communications ne devrait pas dépendre du trajet. » Un appel retenu par le classement
// d'Opus (choix, « au cœur » ou « à côté ») va aussi dans « À préparer », à toute distance, comme il irait s'il était proche.
// Un appel vu par Opus sans être retenu, ou trouvé par la seule note A2 « à côté », reste parmi les lointains.
export const appelLoinAuCoeur = (e: Trie) => e.zone === 'loin' && estEcheance(e) && (!!e.coeur || (!!e.choix && !e.nonRetenu));
/** E4 (R3) : jusqu'où un choix « au cœur » d'Opus revient dans la liste principale, marqué « Trajet exceptionnel » : le
 *  trajet exceptionnel réglé seulement (Z1 : les Entretiens du contentieux, premier choix, à 3 h pour un trajet exceptionnel de
 *  3 h, rangés « à plus de 2 h »). Jamais au-delà d'un trajet que la personne a choisi (P7-02, P4-04). */
export const limiteRetour = (p: { temps_max_min: number; temps_exception_min: number }) => Math.max(p.temps_max_min, p.temps_exception_min);
/** E4 : limite qui sert de base à la tolérance des lointains : le trajet exceptionnel réglé ; s'il n'est pas réglé, une fois
 *  et demie le trajet habituel et au moins une heure de plus (Z7 : le compilateur certifié, premier choix d'Opus, à 1 h 45 de
 *  Paris pour un trajet d'1 h, reste montré dans la section des lointains). */
export const limiteExceptionnelle = (p: { temps_max_min: number; temps_exception_min: number }) =>
  p.temps_exception_min > p.temps_max_min ? p.temps_exception_min : Math.max(Math.round(p.temps_max_min * 1.5), p.temps_max_min + 60);
/** E4 : au-delà de la limite exceptionnelle, un événement au cœur des sujets (note A2 au cœur, ou choix « au cœur » d'Opus)
 *  reste montré dans la section des lointains jusqu'à 35 % de plus, jamais au-delà. Mesuré (travail/reference, 10 profils) :
 *  les testeurs des passes 4 à 6 tenaient pour pertinents des événements de 1 % à 31 % au-delà de leur trajet exceptionnel
 *  (PéDiPol à Toulouse pour P4, « (im)possible salariat » à Strasbourg pour P7, majeurs vulnérables à Clermont pour P5), quand
 *  ceux de C2 rejetaient Metz, Caen, Agen, Lille ou Tours, de 47 % à 160 % au-delà (Z1, trajet exceptionnel de 3 h). */
export const TOLERANCE_LOINTAINS = 1.35;
export const toleranceLointains = (limite: number) => Math.round(limite * TOLERANCE_LOINTAINS);
/** D3 (décision de Nathan, 22/12/2026) : les temps de trajet sont arrondis à 5 min ; une grande gare tombée juste au-dessus du
 *  réglage disparaissait (Paris à 2 h 05 pour un réglage de 2 h : Caen passait de 4 à 37 événements ; Lyon à 1 h 35 pour
 *  Grenoble à 1 h 30 : de 2 à 13). Tolérance de 5 min sur le trajet HABITUEL seulement (Nathan, 23/12 : le trajet
 *  exceptionnel a déjà sa marge de 35 %), dans cette seule fonction, reprise par le tri, la liste, la carte, les compteurs et
 *  le mail. Le trajet exceptionnel se compare sans tolérance, par dansExceptionnel. Le temps affiché reste le vrai (2 h 05). */
export const TOLERANCE_TRAJET = 5;
export const dansTrajet = (m: number, limite: number) => m <= limite + TOLERANCE_TRAJET;
export const dansExceptionnel = (m: number, limite: number) => m <= limite;
/** D4 (décision de Nathan, 22/12/2026) : « Lille à 3 h 10 un mercredi à 19 h » (Z6, trajet exceptionnel de 3 h), montré parmi
 *  les lointains au cœur, refusé faute de retour possible le soir même. Un lointain au-delà du trajet exceptionnel qui tient
 *  en un seul jour n'est plus montré d'office si l'on ne peut pas rentrer le soir même : fin de l'événement (heure de fin,
 *  sinon début plus DUREE_ESTIMEE), plus l'accès à la gare, après le dernier train qui arrive avant minuit (table des trains,
 *  colonne retour). Sans cette donnée (voiture, ville hors table, table pas encore recalculée) : règle simple, la fin plus le
 *  trajet avant minuit. Sans heure de début, ou sur plusieurs jours (on dort sur place), rien ne change.
 *  Seulement le soir (début à SOIREE ou après) : mesuré le 22/12 sur les profils réels, C2 et la référence, le critère ne
 *  touchait que deux cas, Lille à 19 h (Z6, refusé faute de retour) et « Un (im)possible salariat » à Strasbourg, 16 h 30
 *  à 18 h, 5 h 15 de Saint-Étienne, sans retour le soir non plus mais jugé pertinent par le testeur P7 (« pour moi » des 20
 *  premiers 2,52 -> 1,52 sans cette condition). Une soirée lointaine (on ne vient que pour elle et l'on dort sur place) est
 *  écartée ; un événement de journée garde sa place. */
export const MINUIT = 24 * 60;
export const DUREE_ESTIMEE = 120;
export const SOIREE = 18 * 60;
export function retourPossible(trains: Donnees['trains'], transport: Profil['transport'], e: Evenement, minutes: number | null, avion?: boolean) {
  if (e.en_ligne || avion || minutes == null || e.lat == null || e.lon == null) return true;
  if (e.date_fin && e.date_fin > e.date_debut) return true;
  const debut = enMinutes(e.heure_debut);
  if (debut == null || debut < SOIREE) return true;
  const f0 = enMinutes(e.heure_fin);
  const fin = f0 != null && f0 > debut ? f0 : debut + DUREE_ESTIMEE;
  const dernier = transport !== 'voiture' && trains?.retour ? trains.retour(e.lat, e.lon) : undefined;
  return dernier != null ? fin <= dernier : fin + minutes <= MINUIT;
}
/** Passe 2 (choix de Nathan, 01/12/2026) : masqués d'office, un appel ou un financement qui ferme dans moins de 2 jours
 *  (P3 : deux appels clos le jour même en haut de page, « inutilisables »), et celui qui n'a ni lieu ni date limite. */
export const appelMasque = (e: Evenement) => (e.type === 'appel' || e.type === 'financement')
  && (e.date_limite ? e.date_limite < jourPlus(aujourdhui(), 2) : (!e.en_ligne && !e.ville && e.lat == null));
/** R34 (30/11/2026) : ce que la grille du CALENDRIER montre : la liste, plus les événements lointains enregistrés.
 *  Le nombre annoncé au-dessus de la vue se calcule avec la même fonction que la grille. */
export const dansLeCalendrier = (e: Trie) => dansLaListe(e) || e.avis === 'jyvais' || e.avis === 'interesse';

/** Rubriques de la LISTE, dans l'ordre de la page Agenda (seule définition, reprise par la page et par les mesures de
 *  pertinence, travail/jugement/mesure.ts). base : événements déjà triés par date, appels masqués retirés.
 *  02/12/2026 (jugement de pertinence, 036) : le corps de l'agenda ne prend que les événements pertinents (jugés pertinents,
 *  trouvés par les règles sans jugement, personnes suivies ; voir « voisin » dans classer, P4-01) ; les « voisins » ont leur rubrique, « Sujets voisins », après tout le
 *  reste, par date aussi. Mesuré sur 18 profils : avec les voisins mêlés au corps par date, 10 premiers 67 pertinents pour
 *  102 voisins. « Dans les 7 prochains jours » ne prend que des pertinents. */
const enMinutes = (h: string) => { const m = /^(\d{1,2})[:h](\d{2})/.exec(h || ''); return m ? +m[1] * 60 + +m[2] : null; };
/** Événement du jour déjà fini (fin connue, sinon début plus 3 heures). */
export const finiAujourdhui = (e: Trie, ajd: string, maintenantMin: number) => {
  if (e.prochaine !== ajd) return false;
  const d = enMinutes(e.heure_debut), f = enMinutes(e.heure_fin) ?? (d != null ? d + 180 : null);
  return f != null && f < maintenantMin;
};
/** P7-04 (passe 7, 02/12/2026) : en tête de liste, des événements du jour à 8 h 30 à Paris ou à 13 h 30 à 2 h 20 de trajet
 *  (« quasiment impossible d'y être »). Sort de la liste un événement du jour déjà fini, ou, s'il dure un seul jour et se
 *  tient sur place seulement, celui où l'on arriverait plus d'une heure après son début (maintenant + trajet). Un appel
 *  garde sa date limite ; une visio reste jusqu'à sa fin. */
export function horsDAtteinte(e: Trie, ajd: string, maintenantMin: number) {
  if (estEcheance(e) || e.prochaine !== ajd) return false;
  if (finiAujourdhui(e, ajd, maintenantMin)) return true;
  if (e.en_ligne || e.visio === true || (e.date_fin && e.date_fin > ajd)) return false;
  const d = enMinutes(e.heure_debut);
  return d != null && maintenantMin + (e.minutes ?? 0) > d + 60;
}
/** P9-04 : événement de son laboratoire qui ne touche aucun de ses sujets (rubrique « De ton laboratoire »). */
export const parLabo = (e: Trie) => e.raisons.some(r => r.genre === 'labo') && !e.raisons.some(r => r.genre === 'personne' || (r.genre === 'pont' && !r.aussi) || (r.genre === 'mot' && !r.domaine));
export const LABO_MAX = 10;
const minutesParis = () => { const [h, m] = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()).split(':').map(Number); return h * 60 + m; };
/** LOG01 (revue du 14/12/2026) : « De ton laboratoire » ne montrait que les 10 prochains, mais dansLaListe, les pastilles,
 *  « N pour toi » et les compteurs de l'accueil comptaient tous les autres (36 comptés pour 10 montrés). Seule règle, posée à la
 *  sortie du tri : au-delà des LABO_MAX prochains dans le trajet (ceux qu'on peut encore atteindre aujourd'hui), un événement
 *  de laboratoire sans sujet est marqué horsListe, et dansLaListe l'écarte. Les objets marqués sont des copies. */
export function marquerLaboHorsListe<T extends Trie>(liste: T[], ajd = aujourdhui(), maintenantMin = minutesParis()): T[] {
  const garde = new Set(liste.filter(e => parLabo(e) && e.zone !== 'loin' && !appelMasque(e) && !horsDAtteinte(e, ajd, maintenantMin))
    .sort((a, b) => a.prochaine.localeCompare(b.prochaine)).slice(0, LABO_MAX).map(e => e.id));
  return liste.map(e => parLabo(e) && e.zone !== 'loin' && !garde.has(e.id) ? { ...e, horsListe: true } : e.horsListe ? { ...e, horsListe: false } : e);
}
export type OrdreListe = 'date' | 'interet';
/** F7 (passe C3, Z3-07, 24/12/2026) : « six séminaires LBMC se suivent sans titre d'exposé, avec des raisons presque
 *  identiques ; ils occupent plus de la moitié de mes 10 premiers résultats et je ne peux en juger aucun ». Séance d'un
 *  séminaire dont la fiche ne dit que la série et l'orateur : titre « Séminaire <série> : <nom> » (ou la série seule), sans
 *  résumé qui dise le sujet. Opus les retient « à côté » sur la seule discipline du laboratoire ; dans cette bande, elles
 *  passent après les choix qui disent leur sujet, dans l'ordre d'Opus (rien n'est retiré). */
const PARTICULES_NOM = new Set(['de', 'da', 'di', 'del', 'van', 'von', 'der', 'le', 'la', 'du', 'des', 'el', 'ben', 'bin', 'y', 'et', '&', 'and']);
/** Que des noms propres, sigles et nombres (« Simone Köhler », « Physiologies », « FB 03 », « Nina Nusbaumer & Benoît Crabbé »),
 *  suivis au plus d'une affiliation entre parenthèses ou après une virgule. */
function nomsSeuls(x: string) {
  const tete = x.split(/\s*[,(]/)[0].trim();
  const mots = tete.split(/\s+/).filter(Boolean);
  return mots.length >= 1 && mots.length <= 5 && mots.every(m => PARTICULES_NOM.has(m.toLowerCase()) || /^[\p{Lu}\p{N}]/u.test(m));
}
export function sansTitreExpose(e: { titre: string; resume?: string; intervenants?: string; type?: string }) {
  const t = String(e.titre ?? '').replace(/^\s*\[|\]\s*$/g, '').trim();
  const m = /^(s[ée]minaire|seminar|seminario|colloquium|kolloquium|lecture|conf[ée]rence)\b\s*(.*)$/iu.exec(t);
  if (!m || /[«"“”]/.test(t)) return false;
  if ((String(e.resume ?? '').match(/[\p{L}\p{N}]+/gu) ?? []).length >= 20) return false;
  // Série, puis l'orateur après un séparateur (« : », « - », « | »), ou la série seule.
  const parts = m[2].split(/\s*(?::|\||\s[-–—]\s)\s*/);
  if (parts.length > 2) return false;
  const [serie, orateur] = parts;
  if (!nomsSeuls(serie.replace(/^(externe|interne|invit[ée]\.?e?s?|de|du|des|d[’'])\s+/i, '') || 'X')) return false;
  if (orateur === undefined) return true;
  const premier = normaliser(String(e.intervenants ?? '').split(/[,;(]/)[0]);
  return (!!premier && normaliser(orateur).startsWith(premier)) || nomsSeuls(orateur);
}
// ---------- P3, ordre pour la densité (K16, 28/12/2026, cadrage/k16-classement/mesure-et-ordre.md) ----------
// Par intérêt, le premier écran était les dix prochains jours (E12) : la bande « Dans les deux prochaines semaines » réunissait
// par date les choix d'Opus et les entrées des règles (par le seul domaine, sujet dans le résumé seulement). P3 :
//  (a) cette bande ne garde que les événements bien notés (note 2 ou 3, noteP3) ;
//  (b) la bande suivante, « Plus tard, le plus utile pour toi d'abord », est remplie par la note, avec une part pour chaque
//      sujet dans les 30 premiers et une seule séance d'un même cycle dans les 10 premiers (calibration de Steck, MMR) ;
//  (c) une place sur cinq y va à une « curiosité » : un voisin bien noté ou un événement utile à la carrière (soutenance,
//      bourse, appel d'une revue, journée doctorale selon le poste), présenté comme voisin ;
//  (d) un lointain qui vaut le déplacement (choix « au cœur » d'Opus, sur une journée ou plus) est montré dans « À plus de
//      N h » même sans retour le soir, et cette section est rangée par la note.
// ORDRE_P3=off rend l'ordre d'avant (mesures, retour arrière) ; ORDRE_P3=on le force.
export const ordreP3Actif = () => process.env.ORDRE_P3 === 'on' || (process.env.ORDRE_P3 !== 'off' && P3_PAR_DEFAUT);
/** P3 en ligne ou non (décision K16 du 28/12/2026, d'après la mesure M). */
export const P3_PAR_DEFAUT = false;
/** Note d'un événement pour l'ordre P3, de 0 à 3, tirée de ce que le tri sait déjà (aucun appel d'IA) : 3, choix « au cœur »
 *  d'Opus ou personne suivie ; 2, au cœur par les règles avec un sujet écrit dans le titre ou jugé pertinent ; 1, au cœur
 *  par un indice plus faible, voisin, pont ou laboratoire ; 0, le reste (entrée par le seul domaine). */
export function noteP3(e: Trie): 0 | 1 | 2 | 3 {
  // P1 : quand Opus a noté l'événement, sa note fait foi (une personne suivie reste à 3).
  if (e.noteOpus != null) return e.raisons.some(r => r.genre === 'personne') ? 3 : Math.max(0, Math.min(3, Math.round(e.noteOpus))) as 0 | 1 | 2 | 3;
  if (e.raisons.some(r => r.genre === 'personne')) return 3;
  if (e.choix && !e.nonRetenu && e.choix.bande !== 'cote') return 3;
  const sujets = e.raisons.filter(r => r.genre === 'mot' && !r.domaine);
  const coeurRegles = e.score >= 5 * A2.coeur;
  if (coeurRegles && sujets.some(r => !r.voisin && (r.ou === 'titre' || r.jv === 'P'))) return 2;
  if (e.choix && !e.nonRetenu && e.choix.bande === 'cote') return 2;
  if (sujets.length || e.raisons.some(r => r.genre === 'pont' || r.genre === 'labo')) return 1;
  return 0;
}
const FAMILLES_DEBUT = new Set(['doctorat', 'master', 'debut']);
/** Utile à la carrière quel que soit le sujet exact (H3 des vrais inscrits) : soutenance, bourse ou financement, appel d'une
 *  revue ; journée doctorale, école d'été ou atelier de jeunes chercheurs pour un doctorant, un master ou un début de carrière
 *  (ou un poste inconnu). */
export function utileCarriere(e: Trie, familles: Set<string>): boolean {
  if (e.type === 'soutenance' || e.type === 'financement' || estRevue(e)) return true;
  const debut = !familles.size || [...familles].some(f => FAMILLES_DEBUT.has(f));
  return debut && (e.type === 'ecole' || /journ[ée]es? doctorales?|doctoriales|jeunes chercheu|doctoral (day|workshop|school)|early[- ]career|summer school|[ée]cole d['’][ée]t[ée]/iu.test(e.titre));
}
/** Journée entière ou plus : sur plusieurs jours, ou colloque, congrès, école, journée d'étude. */
export const journeeOuPlus = (e: Evenement) => (!!e.date_fin && e.date_fin > e.date_debut) || e.type === 'colloque' || e.type === 'ecole'
  || /journ[ée]e d['’][ée]tudes?|congr[eè]s|symposium|workshop|colloque/iu.test(e.titre);
const cleCycle = (e: Trie) => {
  const t = normaliser(String(e.titre).split(/\s*[:|]\s*/)[0]);
  return e.source + '|' + (t.split(' ').length >= 2 ? t : normaliser(e.titre));
};
export type RubriquesListe = ReturnType<typeof rubriquesAvant>;
/** P3 posé sur les rubriques d'avant (ordre par intérêt seulement). */
function ordonnerP3(r: RubriquesListe, base0: Trie[], ajd: string, maintenantMin: number, familles: Set<string>): RubriquesListe & { curiosites: Set<string> } {
  const TETE = 30, horizon = jourPlus(ajd, 14);
  const note = new Map<Trie, number>();
  const n = (e: Trie) => { let x = note.get(e); if (x == null) note.set(e, x = noteP3(e)); return x; };
  const quandCoeur = (e: Trie) => estEcheance(e) ? e.date_limite! : e.prochaine;
  const pres = (e: Trie) => (!e.en_ligne && e.minutes != null && (e.minutesMax ?? e.minutes) <= 30) ? 0 : 1;
  const parDate = (a: Trie, b: Trie) => a.prochaine.localeCompare(b.prochaine) || pres(a) - pres(b);
  // (a) Première bande : bien notés seulement (personnes suivies des deux semaines comprises) ; les autres rejoignent les mois.
  const suiviesProches = r.suivies.filter(e => e.prochaine <= horizon && n(e) >= 2);
  const semaine = [...r.semaine.filter(e => n(e) >= 2), ...suiviesProches].sort((a, b) => quandCoeur(a).localeCompare(quandCoeur(b)) || pres(a) - pres(b));
  const sortis = r.semaine.filter(e => n(e) < 2);
  // (b) Candidats de la bande suivante : choix d'Opus, personnes suivies, et tout ce qui est noté 2 ou plus dans les mois.
  const pris = new Set<Trie>(semaine);
  const candidats = [...new Set([...r.choixCoeur, ...r.suivies, ...r.principaux.filter(e => n(e) >= 2), ...r.sansLieu.filter(e => n(e) >= 2)])].filter(e => !pris.has(e));
  // (c) Curiosités : voisins bien notés (choix « à côté » d'Opus, ou note des règles au moins à mi-chemin du cœur, ou jugés),
  // et événements utiles à la carrière, dans le trajet.
  const voisinBienNote = (e: Trie) => (!!e.choix && !e.nonRetenu && e.choix.bande === 'cote') || e.score >= 5 * (A2.cote + A2.coeur) / 2
    || e.raisons.some(x => x.genre === 'mot' && !x.domaine && (x.jv === 'P' || x.jv === 'V'));
  const noteCur = (e: Trie) => (e.choix && !e.nonRetenu && e.choix.bande === 'cote' ? 3 : 0) + (utileCarriere(e, familles) ? 2 : 0) + (voisinBienNote(e) ? 1 : 0);
  const curieux = [...new Set([...r.choixCote, ...r.voisins, ...r.autres, ...r.ailleurs, ...r.echeances, ...r.principaux.filter(e => n(e) < 2)])]
    .filter(e => e.zone !== 'loin' && !pris.has(e) && (voisinBienNote(e) || utileCarriere(e, familles)))
    .sort((a, b) => noteCur(b) - noteCur(a) || (a.choix?.rang ?? 99) - (b.choix?.rang ?? 99) || quandCoeur(a).localeCompare(quandCoeur(b)));
  // Part de chaque sujet : au moins une place pour tout sujet qui a un candidat, puis une part égale des 30 premiers.
  const sujetsDe = (e: Trie) => [...new Set(e.raisons.filter(x => x.genre === 'mot' && !x.domaine).map(x => x.libelle))];
  const tousSujets = new Set([...semaine, ...candidats].flatMap(sujetsDe));
  const part = Math.max(1, Math.floor(TETE / Math.max(1, tousSujets.size)));
  const compte = new Map<string, number>();
  const cycles = new Set<string>();
  let pos = 0;
  const poser = (e: Trie) => { pos++; pris.add(e); for (const x of sujetsDe(e)) compte.set(x, (compte.get(x) ?? 0) + 1); if (pos <= 10) cycles.add(cleCycle(e)); };
  for (const e of semaine) poser(e);
  const bande: Trie[] = [], curiosites = new Set<string>();
  const nBande = Math.max(10, TETE - semaine.length);
  const jours = (e: Trie) => Math.max(0, (Date.parse(quandCoeur(e) + 'T12:00:00Z') - Date.parse(ajd + 'T12:00:00Z')) / 86_400_000);
  const gain = (e: Trie) => {
    const sj = sujetsDe(e);
    const manque = sj.some(x => !compte.get(x)) ? 12 : sj.some(x => (compte.get(x) ?? 0) < part) ? 4 : 0;
    const cycle = pos < 10 && cycles.has(cleCycle(e)) ? 15 : 0;
    return n(e) * 10 + manque - cycle + (e.choix && !e.nonRetenu ? (21 - Math.min(20, e.choix.rang)) / 10 : 0) - Math.min(3, jours(e) / 60);
  };
  while (bande.length < nBande) {
    const restants = candidats.filter(e => !pris.has(e));
    if ((pos + 1) % 5 === 0) {
      const c = curieux.find(e => !pris.has(e));
      if (c && restants.length) { poser(c); bande.push(c); curiosites.add(c.id); continue; }
    }
    if (!restants.length) break;
    let best = restants[0], g = gain(best);
    for (const e of restants.slice(1)) { const x = gain(e); if (x > g) { best = e; g = x; } }
    poser(best); bande.push(best);
  }
  const hors = (l: Trie[]) => l.filter(e => !pris.has(e));
  // (d) Lointains : rangés par la note, puis par date ; un choix « au cœur » d'Opus sur une journée ou plus y entre même sans
  // retour le soir (voir aussi classement.ts).
  const coeur = [...r.coeur].sort((a, b) => n(b) - n(a) || parDate(a, b));
  void base0; void maintenantMin;
  return {
    ...r, semaine, choixCoeur: bande, suivies: hors(r.suivies), principaux: [...hors(r.principaux), ...sortis].sort(parDate),
    ailleurs: hors(r.ailleurs), echeances: hors(r.echeances), sansLieu: hors(r.sansLieu), coeur, choixCote: hors(r.choixCote),
    voisins: hors(r.voisins), autres: hors(r.autres), labo: hors(r.labo), curiosites,
  };
}
/** Rubriques de la liste ; par intérêt et avec P3 en ligne (ou o.p3), dans l'ordre P3. postes : familles du poste (curiosités). */
export function rubriquesListe(base0: Trie[], tempsMax: number, ajd: string, maintenantMin: number, ordre: OrdreListe = 'interet', o: { p3?: boolean; postes?: string[] } = {}): RubriquesListe & { curiosites?: Set<string> } {
  const r = rubriquesAvant(base0, tempsMax, ajd, maintenantMin, ordre);
  if (ordre !== 'interet' || !(o.p3 ?? ordreP3Actif())) return r;
  const fam = new Map<string, string>(((POSTES_REF as any).postes as { code: string; famille: string }[]).map(x => [x.code, x.famille]));
  const familles = new Set((o.postes ?? []).map(c => fam.get(c)).filter((x): x is string => !!x));
  return ordonnerP3(r, base0, ajd, maintenantMin, familles);
}
function rubriquesAvant(base0: Trie[], tempsMax: number, ajd: string, maintenantMin: number, ordre: OrdreListe = 'interet') {
  // Tri A2 et classement par Opus (02/12/2026) : deux bandes visibles, « Au cœur de tes sujets » puis « À côté de tes
  // sujets » (voisin), jamais repliées.
  // P7-04 (passe 7, 02/12/2026) : « 11 déc., 3 déc., 4 déc., 17 juin 2027, 10 déc. » : les choix d'Opus ouvraient chaque bande
  // dans l'ordre du classement, sans que rien le dise, et six testeurs sur dix cherchaient d'abord par date. La page dit
  // maintenant l'ordre et le fait choisir : « par intérêt » (défaut : choix d'Opus en tête de bande, dans son ordre ; mesuré,
  // c'est l'ordre qui met le plus de pertinents dans les 10 premiers) ou « par date » (le classement choisit ce qui est dans
  // chaque bande, ses choix rejoignent les rubriques par date avec leur ligne « pourquoi pour toi »).
  const parRang = (a: Trie, b: Trie) => a.choix!.rang - b.choix!.rang;
  const dans7 = jourPlus(ajd, 7);
  const base2 = base0.filter(e => !horsDAtteinte(e, ajd, maintenantMin));
  // P9-04 (passe 9, 03/12/2026) : les dix testeurs ont déclaré leur laboratoire et ne le retrouvaient pas (LARHRA : 36
  // événements à venir rattachés, 3 visibles, hors sujet). Un événement de son laboratoire qui ne touche aucun de ses sujets a
  // sa rubrique, « De ton laboratoire », les 10 prochains, dans le trajet ; il ne se mêle pas aux bandes des sujets.
  // LOG01 : le plafond de 10 est posé une seule fois, à la sortie du tri (marquerLaboHorsListe) ; un lointain de son
  // laboratoire retenu « au cœur » (choix d'Opus) n'est plus filtré : il va dans « Loin mais au cœur » comme les autres.
  // 15/12/2026 (culture, migration 062) : films, expositions, spectacles et ciné-débats ne se mêlent jamais aux bandes des
  // sujets ; ils ont leur rubrique, « À voir aussi » (aVoirAussi).
  // Jamais seule : sans aucun événement ordinaire dans le trajet, la rubrique ne s'affiche pas.
  const base3 = base2.filter(e => !estOeuvre(e));
  const aVoir = base3.some(e => e.zone !== 'loin' && !e.horsListe) ? aVoirAussi(base2, ajd) : [];
  const labo = base3.filter(e => parLabo(e) && e.zone !== 'loin' && !e.horsListe).sort((a, b) => a.prochaine.localeCompare(b.prochaine)).slice(0, LABO_MAX);
  const base1 = base3.filter(e => !(parLabo(e) && e.zone !== 'loin') && !e.horsListe);
  // P7-02 : un choix au-delà du trajet n'ouvre jamais une bande (il est dans « Loin mais au cœur », voir coeur).
  const enTete = (e: Trie) => ordre === 'interet' && !!e.choix && e.zone !== 'loin' && !appelMasque(e);
  const choixCoeur = base1.filter(e => enTete(e) && !e.voisin).sort(parRang);
  // F7 (C3) : dans « À côté », les séances sans titre d'exposé après celles qui disent leur sujet (sansTitreExpose).
  const choixCote = base1.filter(e => enTete(e) && e.voisin).sort((a, b) => Number(sansTitreExpose(a)) - Number(sansTitreExpose(b)) || parRang(a, b));
  const base = base1.filter(e => !enTete(e));
  const suivies = base.filter(e => e.raisons.some(r => r.genre === 'personne') && !estEcheance(e) && e.zone !== 'loin').sort((a, b) => a.prochaine.localeCompare(b.prochaine));
  const corps = base.filter(e => e.zone === 'proche' && !estEcheance(e) && !suivies.includes(e) && !e.voisin);
  // Passe 2 (choix de Nathan, 01/12/2026) : en tête, ce qui a lieu dans les 7 jours ; puis le reste par mois ; les appels
  // ont leur rubrique, triée par date limite. P5-06 : un seul fil chronologique.
  void tempsMax;
  // P8-03 (passe 8) : à date égale, ce qui est à 30 min ou moins passe devant (Pessac derrière Lisbonne le même jour).
  const pres = (e: Trie) => (!e.en_ligne && e.minutes != null && (e.minutesMax ?? e.minutes) <= 30) ? 0 : 1;
  const parDate = (a: Trie, b: Trie) => a.prochaine.localeCompare(b.prochaine) || pres(a) - pres(b);
  // E12 (passe C2, 21/12/2026) : « un séminaire d'avril avant ce qui finit demain », « pas de vue deux semaines » (Z1, Z3, Z6).
  // Par intérêt, une première bande, « Dans les deux prochaines semaines », réunit par date tout ce qui est au cœur et a lieu
  // (ou ferme, pour un appel) dans les 14 jours, choix d'Opus compris ; puis les choix d'Opus plus lointains, dans son ordre
  // (« Plus tard, le plus utile pour toi d'abord ») ; puis le reste par mois. Par date : un seul fil (F1, plus bas).
  const horizon = ordre === 'interet' ? jourPlus(ajd, 14) : dans7;
  const quandCoeur = (e: Trie) => estEcheance(e) ? e.date_limite! : e.prochaine;
  const choixProches = ordre === 'interet' ? choixCoeur.filter(e => quandCoeur(e) <= horizon) : [];
  choixCoeur.splice(0, choixCoeur.length, ...choixCoeur.filter(e => !choixProches.includes(e)));
  const semaine = [...corps.filter(e => e.prochaine <= horizon), ...choixProches]
    .sort((a, b) => quandCoeur(a).localeCompare(quandCoeur(b)) || pres(a) - pres(b));
  const principaux = corps.filter(e => e.prochaine > horizon).sort(parDate);
  // P5-01 (passe 5) : « Loin mais au cœur de tes sujets », au-delà du trajet ; P7-02 : choix d'Opus lointains compris.
  // Une intervention lointaine d'une personne suivie y va aussi (elle était dans « Personnes suivies », au cœur de la liste).
  const coeur = base.filter(loinAuCoeur).sort((a, b) => Number(!!b.vedetteLoin) - Number(!!a.vedetteLoin) || parDate(a, b));
  const echeances = base.filter(e => estEcheance(e) && ((e.zone !== 'loin' && !e.voisin) || appelLoinAuCoeur(e))).sort((a, b) => (a.date_limite ?? '').localeCompare(b.date_limite ?? ''));
  // R31 (30/11/2026) : un appel trouvé par un pont (zone « ailleurs ») n'est montré qu'une fois, dans « À préparer ».
  const ailleurs = base.filter(e => e.zone === 'ailleurs' && !estEcheance(e)).sort(parDate);
  const sansLieu = base.filter(e => e.zone === 'sans_lieu' && !estEcheance(e) && !e.voisin && !suivies.includes(e)).sort(parDate);
  // Voisins : sur place ou en visio dans le trajet, sans lieu, appels compris, par la date affichée (date limite d'un appel).
  const quand = (e: Trie) => estEcheance(e) ? e.date_limite! : e.prochaine;
  // Un voisin par un de tes sujets passe avant un voisin par la seule discipline, chacun par date.
  const parDomaine = (e: Trie) => !e.raisons.some(r => r.genre === 'mot' && !r.domaine);
  const tousVoisins = base.filter(e => e.voisin && e.zone !== 'loin' && e.zone !== 'ailleurs' && !suivies.includes(e))
    .sort((a, b) => Number(parDomaine(a)) - Number(parDomaine(b)) || quand(a).localeCompare(quand(b)));
  // P7-01 : les événements vus par le classement sans être retenus, en dernier dans « À côté », par date.
  const voisins = tousVoisins.filter(e => !e.nonRetenu);
  const autres = tousVoisins.filter(e => e.nonRetenu).sort((a, b) => quand(a).localeCompare(quand(b)));
  if (ordre === 'date') {
    // F1 (passe à l'aveugle C3, 24/12/2026) : « même le tri par date reste coupé en rubriques » (7 testeurs sur 7, Z3-05, Z4-05 :
    // « février puis juin, alors que des événements ont lieu le 7 janvier » ; Z7-10). Par date, tout ce qui est au cœur des
    // sujets (prochains jours, personnes suivies, mois, ponts, appels par leur date limite, sans lieu) forme un seul fil :
    // « Dans les deux prochaines semaines », puis les mois. Les bandes à part restent à part, à leur place : « À plus de
    // N h », « À côté de tes sujets », « De ton laboratoire », « À voir aussi ». L'ordre par intérêt ne change pas.
    const fil = [...new Set([...semaine, ...suivies, ...principaux, ...ailleurs, ...echeances, ...sansLieu])]
      .sort((a, b) => quandCoeur(a).localeCompare(quandCoeur(b)) || pres(a) - pres(b));
    const dans14 = jourPlus(ajd, 14);
    return { choixCoeur, semaine: fil.filter(e => quandCoeur(e) <= dans14), suivies: [] as Trie[], principaux: fil.filter(e => quandCoeur(e) > dans14), coeur, ailleurs: [] as Trie[], echeances: [] as Trie[], sansLieu: [] as Trie[], labo, choixCote, voisins, autres, aVoir };
  }
  return { choixCoeur, semaine, suivies, principaux, coeur, ailleurs, echeances, sansLieu, labo, choixCote, voisins, autres, aVoir };
}
/** Plafond de « À voir aussi » par semaine (lundi à dimanche de la prochaine date). */
export const A_VOIR_PAR_SEMAINE = 3;
/** « À voir aussi » (15/12/2026, repérage culture) : œuvres retenues par le tri (jugées pertinentes ou voisines), dans le
 *  trajet, une carte par œuvre, 3 par semaine au plus ; un ciné-débat qui nomme un intervenant passe devant, puis le
 *  pertinent avant le voisin. Une exposition ne remonte qu'autour de son ouverture (7 jours avant ou après) et dans ses deux
 *  dernières semaines. */
export function aVoirAussi(liste: Trie[], ajd: string): Trie[] {
  const dans7 = jourPlus(ajd, 7), il7 = jourPlus(ajd, -7), dans14 = jourPlus(ajd, 14);
  const ok = liste.filter(e => estOeuvre(e) && e.zone !== 'loin' && e.zone !== 'ailleurs' && !e.horsListe && !e.nonRetenu
    && (e.type !== 'exposition' || (e.date_debut <= dans7 && (e.date_debut >= il7 || (e.date_fin ?? e.date_debut) <= dans14))));
  const rang = (e: Trie) => (debatNomme(e) ? 0 : 2) + (e.voisin ? 1 : 0);
  // Semaine : le lundi de la prochaine date (une exposition en cours compte pour la semaine de ce jour).
  const lundi = (j: string) => { const d = new Date(j + 'T12:00:00Z'); return jourPlus(j, -((d.getUTCDay() + 6) % 7)); };
  const semaineDe = (e: Trie) => lundi(e.prochaine < ajd ? ajd : e.prochaine);
  const tries = [...ok].sort((a, b) => semaineDe(a).localeCompare(semaineDe(b)) || rang(a) - rang(b) || a.prochaine.localeCompare(b.prochaine));
  // Même film en ciné-débat et en séance ordinaire (« Soirée d'ouverture : X » puis « X ») : une seule carte, le débat.
  const nom = (e: Trie) => normaliser(String(e.titre).split(/\s*(?:\/\/|:)\s*/).pop() ?? '').trim();
  const vues = new Set<string>(), noms = new Set<string>(), parSemaine = new Map<string, number>(), sortie: Trie[] = [];
  for (const e of tries) {
    const o = e.oeuvre!, s = semaineDe(e), n = nom(e);
    if (vues.has(o) || (n.length >= 6 && noms.has(n)) || (parSemaine.get(s) ?? 0) >= A_VOIR_PAR_SEMAINE) continue;
    vues.add(o); noms.add(n); parSemaine.set(s, (parSemaine.get(s) ?? 0) + 1); sortie.push(e);
  }
  return sortie;
}
/** Ordre d'affichage de la liste, rubrique par rubrique (comme la page Agenda). */
export function ordreListe(base: Trie[], tempsMax: number, ajd: string, maintenantMin: number, ordre: OrdreListe = 'interet', o: { p3?: boolean; postes?: string[] } = {}) {
  const r = rubriquesListe(base, tempsMax, ajd, maintenantMin, ordre, o);
  // D6 (tests C1, 14/12/2026) : « De ton laboratoire » passe après « À côté de tes sujets » : un séminaire de son labo sans
  // aucun de ses sujets ne prend plus la place d'un événement de ses sujets (HDR et séances d'axe hors sujet en tête, Y6).
  return [...r.semaine, ...r.choixCoeur, ...r.suivies, ...r.principaux, ...r.ailleurs, ...r.echeances, ...r.sansLieu, ...r.coeur, ...r.choixCote, ...r.voisins, ...r.autres, ...r.labo, ...r.aVoir];
}

/** Temps de train réels (table calculée sur les horaires SNCF) depuis le point de départ : gare la plus proche de chaque bout
 *  (à moins de 20 km), plus le trajet d'accès estimé (10 min + 2 min par km). Renvoie une fonction (lat, lon) -> minutes ou undefined. */
export async function tempsTrainDepuis(c: pg.PoolClient, depart: { lat: number; lon: number }, sansTgv = false) {
  const gares = await toutesGares(c);
  if (!gares.length) return null;
  // Tests à l'aveugle T6 et T7 (01/12/2026) : Paris à 4 h 10 de Saint-Étienne (2 h 50 en vrai), Lyon à 1 h 25. Seules les
  // 3 gares les plus proches de chaque bout comptaient : au centre de Paris ce sont des haltes de RER, et la gare de Lyon,
  // à 2 km, était ignorée ; à Saint-Étienne, Châteaucreux n'est que la 4e. Toutes les gares à moins de 20 km comptent
  // désormais, le trajet d'accès (10 min + 2 min par km) départageant naturellement les plus lointaines.
  // 14/12/2026 (premier tri d'une instance) : chaque appel mesurait la distance aux 1 500 gares (0,9 s pour un profil).
  // Une gare à plus de 0,2 degré de latitude est à plus de 22 km : écartée sans calcul, mêmes gares retenues, même ordre.
  const proches = (lat: number, lon: number) => {
    const r: { g: (typeof gares)[number]; km: number }[] = [];
    for (const g of gares) { if (Math.abs(g.lat - lat) > 0.2) continue; const km = distanceKm({ lat, lon }, g); if (km < 20) r.push({ g, km }); }
    return r;
  };
  const departs = proches(depart.lat, depart.lon);
  if (!departs.length) return null;
  // D2 : la colonne sans TGV n'est lue que pour un profil qui a coché la case, et seulement une fois remplie par la tâche.
  const colonnes = await colonnesTrains(c);
  const sans = sansTgv && colonnes.sansTgv;
  // D4 : dernier départ de chaque gare vers l'une des gares de départ (arrivée avant minuit), lu dans la même requête : la
  // branche « vers le départ » parcourt déjà ces lignes (une requête à part coûtait un second parcours, 210 ms mesurées).
  const retours = colonnes.retour ? new Map<string, number>() : null;
  const table = await tableTrains(c, departs, undefined, sans, retours);
  for (const d of departs) table.set(d.g.id, Math.min(table.get(d.g.id) ?? Infinity, accesGare(d.km)));
  // P8-18 : la liste des gares accompagne la fonction (ville sans gare : on passe par la plus proche desservie).
  // Même réponse pour les mêmes coordonnées (beaucoup d'événements partagent celles de leur ville) : gardée en mémoire.
  const memo = new Map<string, number | undefined>();
  return Object.assign((lat: number, lon: number) => {
    const cle = `${lat},${lon}`;
    if (memo.has(cle)) return memo.get(cle);
    let mieux: number | undefined;
    for (const a of proches(lat, lon)) { const t = table.get(a.g.id); if (t != null) { const total = t + accesGare(a.km); if (mieux == null || total < mieux) mieux = total; } }
    const r = mieux == null ? undefined : Math.round(mieux / 5) * 5;
    if (memo.size > 50_000) memo.clear();
    memo.set(cle, r);
    return r;
  }, { gares, retour: retours ? (lat: number, lon: number) => {
    // Dernier départ possible depuis le lieu : le plus tardif des gares à moins de 20 km, moins le trajet d'accès.
    let mieux: number | undefined;
    for (const a of proches(lat, lon)) { const t = retours.get(a.g.id); if (t != null) { const v = t - accesGare(a.km); if (mieux == null || v > mieux) mieux = v; } }
    return mieux;
  } : undefined });
}
/** D2, D4 (067) : colonnes remplies par la tâche trains (temps_train_info : sans_tgv). Gardé 12 heures, comme les gares. */
let colonnesMemo: { le: number; v: { sansTgv: boolean; retour: boolean } } | null = null;
async function colonnesTrains(c: pg.PoolClient) {
  if (colonnesMemo && Date.now() - colonnesMemo.le < 12 * 3600_000) return colonnesMemo.v;
  const r = (await c.query(`select cle from temps_train_info where cle in ('sans_tgv', 'retour')`)).rows.map(x => x.cle as string);
  colonnesMemo = { le: Date.now(), v: { sansTgv: r.includes('sans_tgv'), retour: r.includes('retour') } };
  return colonnesMemo.v;
}

/** Trajet d'accès à une gare (marche, métro, tram) : 5 min, plus 1,5 min par km au-delà de 2 km.
 *  Tests à l'aveugle T8 et T9 (01/12/2026) : avec 10 min plus 2 min par km à chaque bout, Paris-Lyon s'affichait 2 h 35
 *  (1 h 56 en TGV) et Paris-Saint-Étienne 4 h ; les chercheurs comparent au temps du train, l'accès doit rester modeste. */
const accesGare = (km: number) => (km < 2 ? 5 : 5 + (km - 2) * 1.5);
/** Passe 3 (P3-04, 01/12/2026) : la liste des gares (1 500 lignes) était relue dans Neon à chaque calcul de trajet. Elle
 *  ne change qu'au recalcul mensuel de la table : gardée en mémoire 12 heures par instance. */
let garesMemo: { le: number; liste: { id: string; lat: number; lon: number }[] } | null = null;
async function toutesGares(c: pg.PoolClient) {
  if (garesMemo && Date.now() - garesMemo.le < 12 * 3600_000) return garesMemo.liste;
  const liste = (await c.query('select id, lat, lon from gares')).rows as { id: string; lat: number; lon: number }[];
  if (liste.length) garesMemo = { le: Date.now(), liste };
  return liste;
}
/** Meilleur temps (accès compris) vers chaque gare depuis les gares de départ. Le trajet le plus court de l'aller ou du
 *  retour compte : la table, calculée sur un seul jour, n'a pas toujours le direct dans les deux sens (Paris-Saint-Étienne
 *  3 h 10 à l'aller, 2 h 50 au retour).
 *  Passe 3 (P3-04) : le minimum est calculé dans la base, qui ne renvoie qu'une ligne par gare d'arrivée (environ 1 500)
 *  au lieu de toutes les lignes de chaque gare de départ (plus de 100 000 depuis le centre de Paris, qui a des dizaines de
 *  gares à moins de 20 km). Mesure dans travail/mesure_trains.ts. */
async function tableTrains(c: pg.PoolClient, departs: { g: { id: string }; km: number }[], max?: number, sansTgv = false, retours: Map<string, number> | null = null) {
  const table = new Map<string, number>();
  const ids = departs.map(d => d.g.id);
  const acces = departs.map(d => accesGare(d.km));
  // D2 : sans TGV, une paire sans liaison en TER ou Intercités en 12 h compte pour plus de 12 h (jamais le temps du TGV).
  const m = sansTgv ? 'coalesce(t.minutes_sans_tgv, greatest(t.minutes, 721))' : 't.minutes';
  // D4 : avec retours, le dernier départ de chaque gare « de » vers une gare de départ (lignes de la seconde branche).
  const ret = retours ? (sansTgv ? 't.retour_sans_tgv' : 't.retour') : '';
  const r = await c.query(`with d(id, acc) as (select * from unnest($1::text[], $2::float8[]))
    select x.autre, min(x.m) m${ret ? ', max(x.r) r' : ''} from (
      select t.a autre, ${m} + d.acc m${ret ? ', null::smallint r' : ''} from temps_train t join d on t.de = d.id
      union all
      select t.de autre, ${m} + d.acc m${ret ? `, ${ret} r` : ''} from temps_train t join d on t.a = d.id) x
    ${max != null ? 'where x.m <= $3' : ''} group by x.autre`, max != null ? [ids, acces, max] : [ids, acces]);
  for (const x of r.rows) { table.set(x.autre, Number(x.m)); if (retours && x.r != null) retours.set(x.autre, Number(x.r)); }
  return table;
}

/** Carte des trajets (K3, 28/11/2026) : gares réellement atteignables en train depuis le point de départ, avec leur temps
 *  (horaires SNCF, même calcul que le tri). Sert à dessiner les « anneaux » vrais au lieu de cercles géométriques.
 *  Gardé en mémoire par point de départ et durée (P3-04). */
const garesAtteignablesMemo = new Map<string, { le: number; v: number[][] }>();
export async function garesAtteignables(c: pg.PoolClient, depart: { lat: number; lon: number }, max: number, sansTgv = false) {
  const sans = sansTgv && (await colonnesTrains(c)).sansTgv;
  const cle = `${depart.lat},${depart.lon},${max},${sans ? 's' : ''}`;
  const m0 = garesAtteignablesMemo.get(cle);
  if (m0 && Date.now() - m0.le < 6 * 3600_000) return m0.v;
  const gares = await toutesGares(c);
  // Toutes les gares à moins de 20 km du départ, comme le tri (tempsTrainDepuis).
  const departs = gares.map(g => ({ g, km: distanceKm(depart, g) })).filter(x => x.km < 20);
  if (!departs.length) return [];
  const table = await tableTrains(c, departs, max, sans);
  const parId = new Map(gares.map(g => [g.id, g]));
  const v = [...table].filter(([id, m]) => m <= max && parId.has(id)).map(([id, m]) => { const g = parId.get(id)!; return [Math.round(g.lon * 1e4) / 1e4, Math.round(g.lat * 1e4) / 1e4, Math.round(m)]; });
  if (garesAtteignablesMemo.size > 200) garesAtteignablesMemo.clear();
  garesAtteignablesMemo.set(cle, { le: Date.now(), v });
  return v;
}

// Migration 061 (appliquée le 14/12/2026) : la colonne formation_continue n'est lue que si elle existe, pour
// que le site et l'instantané marchent avant comme après la migration (une requête de catalogue par processus).
let colonneFormation: Promise<boolean> | null = null;
let colonneOeuvre: Promise<boolean> | null = null;
async function avecOeuvre(c: pg.PoolClient): Promise<boolean> {
  colonneOeuvre ??= c.query(`select 1 from information_schema.columns where table_schema = 'app' and table_name = 'evenements' and column_name = 'oeuvre'`)
    .then(r => (r.rowCount ?? 0) > 0, () => { colonneOeuvre = null; return false; });
  return colonneOeuvre;
}
async function avecFormation(c: pg.PoolClient): Promise<boolean> {
  colonneFormation ??= c.query(`select 1 from information_schema.columns where table_schema = 'app' and table_name = 'evenements' and column_name = 'formation_continue'`)
    .then(r => (r.rowCount ?? 0) > 0, () => { colonneFormation = null; return false; });
  return colonneFormation;
}

// Migration 065 (E6, 21/12/2026) : faits relevés par règles (collecte/faits.ts), même précaution.
let colonneFaits: Promise<boolean> | null = null;
async function avecFaits(c: pg.PoolClient): Promise<boolean> {
  colonneFaits ??= c.query(`select 1 from information_schema.columns where table_schema = 'app' and table_name = 'evenements' and column_name = 'faits'`)
    .then(r => (r.rowCount ?? 0) > 0, () => { colonneFaits = null; return false; });
  return colonneFaits;
}
/** Colonnes de l'heure et du prix : celles de la source, sinon les faits relevés (065). Plus le reste des faits, à part. */
function colonnesFaits(avec: boolean) {
  if (!avec) return { heures: 'heure_debut, heure_fin', prix: 'prix, gratuit', reste: '' };
  return {
    heures: `coalesce(nullif(heure_debut, ''), faits->>'heure_debut', '') heure_debut,
      case when heure_debut = '' and faits ? 'heure_debut' then coalesce(faits->>'heure_fin', '') else heure_fin end heure_fin`,
    prix: `case when prix = '' and gratuit is null then coalesce(faits->>'prix', '') else prix end prix, coalesce(gratuit, (faits->>'gratuit')::boolean) gratuit`,
    reste: `, nullif(coalesce(faits, '{}'::jsonb) - 'heure_debut' - 'heure_fin' - 'prix' - 'gratuit' - 'page', '{}'::jsonb) faits`,
  };
}

// Migration 063 (appliquée le 14/12/2026) : même précaution pour les colonnes de l'annonce par une source fermée.
let colonnesAnnonce: Promise<boolean> | null = null;
async function avecAnnonce(c: pg.PoolClient): Promise<boolean> {
  colonnesAnnonce ??= c.query(`select 1 from information_schema.columns where table_schema = 'app' and table_name = 'evenements' and column_name = 'annonce_inscription'`)
    .then(r => (r.rowCount ?? 0) > 0, () => { colonnesAnnonce = null; return false; });
  return colonnesAnnonce;
}

export async function chargerEvenements(c: pg.PoolClient, depuis = aujourdhui(), modifiesDepuis: string | null = null) {
  const fc = ((await avecFormation(c)) ? ', formation_continue' : '') + ((await avecOeuvre(c)) ? ', oeuvre' : '')
    // Vides pour presque tous les événements : nulls (absents du JSON de l'instantané) plutôt que des chaînes vides.
    + ((await avecAnnonce(c)) ? ", nullif(annonce_par, '') annonce_par, nullif(annonce_genre, '') annonce_genre, nullif(annonce_inscription, '') annonce_inscription" : '')
    + colonnesFaits(await avecFaits(c)).reste;
  const cf = colonnesFaits(await avecFaits(c));
  // 033 (01/12/2026, alerte Neon à 84 % du transfert mensuel) : avec modifiesDepuis, on ne relit que les événements modifiés
  // depuis, masqués compris (avec leur état « retenu ») pour que l'appelant retire ceux qui ne doivent plus paraître.
  const filtre = `not masque and (coalesce(date_fin, date_debut) >= $1 or (date_limite is not null and date_limite >= $1))
      and not (type in ('appel', 'financement') and date_limite is not null and date_limite < $1)`;
  if (modifiesDepuis) return (await c.query(`select id, titre, type, to_char(date_debut,'YYYY-MM-DD') date_debut, ${cf.heures}, to_char(date_fin,'YYYY-MM-DD') date_fin,
      to_char(date_limite,'YYYY-MM-DD') date_limite, lieu, ville, pays, lat, lon, en_ligne, intervenants,
      case when source = 'ancien-agenda' then '' else resume end as resume, themes, disciplines, acces, lien,
      to_char(verifie_le,'YYYY-MM-DD') verifie_le, etiquettes, langue, ${cf.prix}, jauge, visio, source${fc}, array(select to_char(s,'YYYY-MM-DD') from unnest(seances) s order by s) seances,
      (${filtre}) as retenu, to_char(modifie_le, 'YYYY-MM-DD"T"HH24:MI:SS.USOF') as modifie_le
    from evenements where modifie_le > $2::timestamptz and espace = app.espace() order by modifie_le`, [depuis, modifiesDepuis])).rows as (Evenement & { retenu: boolean; modifie_le: string })[];
  return (await c.query(`select id, titre, type, to_char(date_debut,'YYYY-MM-DD') date_debut, ${cf.heures}, to_char(date_fin,'YYYY-MM-DD') date_fin,
      to_char(date_limite,'YYYY-MM-DD') date_limite, lieu, ville, pays, lat, lon, en_ligne, intervenants,
      -- Résumés de l'ancien agenda rédigés par un modèle : ni affichés ni utilisés pour le tri (règle des faits recopiés).
      case when source = 'ancien-agenda' then '' else resume end as resume, themes, disciplines, acces, lien,
      to_char(verifie_le,'YYYY-MM-DD') verifie_le, etiquettes, langue, ${cf.prix}, jauge, visio, source${fc}, array(select to_char(s,'YYYY-MM-DD') from unnest(seances) s order by s) seances
    from evenements where espace = app.espace() and not masque and (coalesce(date_fin, date_debut) >= $1 or (date_limite is not null and date_limite >= $1))
      -- R15 (30/11/2026) : un appel ou un financement dont la date limite est passée n'est plus « à préparer » ni urgent,
      -- même si le colloque qu'il annonce est à venir. Écarté ici, il disparaît partout (liste, calendrier, recherche, compteurs).
      and not (type in ('appel', 'financement') and date_limite is not null and date_limite < $1)
    order by date_debut, heure_debut`, [depuis])).rows as Evenement[];
}

// ---------- Correspondance d'un sujet (F11 : mieux vaut rater que tromper) ----------

// Mots vides ignorés quand on cherche les mots d'une expression dans le désordre (« guerre d'Algérie » dans « guerres en Algérie »).
const VIDES = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'et', 'en', 'a', 'au', 'aux', 'un', 'une', 'sur', 'pour', 'par', 'the', 'of', 'and', 'in', 'on', 'for', 'der', 'die', 'das', 'und', 'von', 'el', 'los', 'las', 'y', 'il', 'lo', 'gli', 'e', 'di', 'del', 'della', 'dans', 'avec', 'to', 'an', 'zur', 'zum', 'im', 'con', 'per']);
// Mots trop généraux pour porter le sens d'une expression : « études du discours » ne se retrouve pas avec « études » et « discours » épars.
const GENERIQUES = new Set(['etude', 'etudes', 'study', 'studies', 'recherche', 'recherches', 'research', 'analyse', 'analyses', 'approche', 'approches',
  'question', 'questions', 'enjeu', 'enjeux', 'theorie', 'theories', 'nouveau', 'nouveaux', 'nouvelle', 'nouvelles', 'rapport', 'rapports',
  'social', 'sociale', 'sociaux', 'sociales', 'journee', 'journees', 'colloque', 'seminaire', 'science', 'sciences', 'perspective', 'perspectives',
  'regard', 'regards', 'pratique', 'pratiques', 'monde', 'temps', 'cas', 'autour', 'entre', 'travers', 'forme', 'formes', 'usage', 'usages',
  'international', 'internationale', 'contemporain', 'contemporaine', 'histoire', 'history', 'politique', 'politiques', 'culture', 'culturel', 'culturelle', 'case', 'cases']);
// Pluriel et féminin (tests à l'aveugle T6, 01/12/2026 : « droit américain » ne trouvait pas « L'Indépendance américaine »,
// « américaine » n'ayant pas la racine d'« américain »). « droite » (la droite politique) n'est pas « droit ».
const racine = (m: string) => m.length > 4 && m !== 'droite' && m !== 'droites' ? m.replace(/(aux|eaux|s|x)$/, '').replace(/e+$/, '') : m;
// P4-03 (passe 4, 02/12/2026) : mots à plusieurs sens ou trop courants qui, seuls, faisaient entrer des faux amis (« travail »
// dans « Travail exploratoire dans un projet Art et Science » pour un sociologue du travail, « Obligations » d'un traité
// d'investissement pour un civiliste, « animaux » ou « Tiere » d'une exposition pour un juriste du droit animalier). Seul,
// un de ces mots n'est jamais un indice suffisant : il en faut un second (un autre mot porteur du sujet, le sens, un jugement).
const AMBIGUS = new Set(['travail', 'travaux', 'work', 'labour', 'labor', 'obligation', 'obligations', 'plateforme', 'plateformes', 'platform',
  'platforms', 'independant', 'independants', 'independante', 'independantes', 'animal', 'animaux', 'animale', 'animales', 'animals',
  'interspecifique', 'interspecifiques', 'education', 'educatif', 'educative', 'educatifs', 'educatives', 'policy', 'numerique', 'numeriques',
  'digital', 'ville', 'villes', 'bete', 'betes', 'tier', 'tiere', 'bird', 'birds', 'oiseau', 'oiseaux', 'espece', 'especes', 'faune', 'wildlife',
  'droit', 'droits', 'law', 'sante', 'protection', 'agence', 'agency', 'environnement', 'environment', 'pouvoir', 'executif',
  // E11 (passe C2) : « pierre (10) » proposé pour « journée carrière » (Z3). La traduction « carrières » trouvait seule, dans le
  // titre, le cycle « Carrières et construction » (carrières de pierre) : carrière dit aussi bien le métier que la pierre.
  'carriere', 'carrieres']);
export const motAmbigu = (m: string) => AMBIGUS.has(m) || AMBIGUS.has(racine(m));
/** Un mot vide ou trop général pour faire un sujet à lui seul (proposition d'ajout depuis la recherche, 01/12/2026). */
export const motTropGeneral = (m: string) => VIDES.has(m) || GENERIQUES.has(m);
const QUALIFIANTS = new Set(['coloniale', 'coloniales', 'colonial', 'saint', 'saints', 'sainte', 'saintes', 'froide', 'civile', 'mondiale', 'numerique', 'virtuel', 'virtuelle']);
const SEP = ' qqsep ';

/** F11 : un sujet ne doit jamais correspondre au nom d'un organisateur (« Alpes » dans « MSH-Alpes », « Grenoble Alpes »). */
const INSTITUTIONS = [
  /\bMSH[\s\-–]+(?:[A-ZÀ-Ý][\p{L}\-]*\s*)+/gu,
  /\bMaison des sciences de l['’]homme(?:\s+(?:de |d['’]|du |des )?[A-ZÀ-Ý][\p{L}\-]*)*/giu,
  /(?<![\p{L}])(?:Université|Universite|University|Universität|Universidad|Università|Institut|Institute|Instituto|Istituto|Laboratoire|Labex|LabEx|Équipex|Equipex|École|Ecole|Centre|Center|Centro|Fondation|Foundation|Musée|Museum|Bibliothèque|Collège|Maison|Pôle|Académie|UMR|UFR|EA|IDEX|Idex)(?![\p{L}])(?:[\s\-]+(?:de la |de l['’]|des |du |de |d['’]|of |the |for |et |and |di |de los |del )?[A-ZÀ-Ý0-9][\p{L}\d\-'’]*)+/gu,
];
export const sansInstitutions = (s: string) => INSTITUTIONS.reduce((x, re) => x.replace(re, ' '), s);

type Terme = { n: string; porteurs: string[]; forts: string[] };
export type Sujet = { mot: string; termes: Terme[]; affichage: Map<string, string>; contexte: Set<string>; domaine?: boolean;
  /** Familles du sujet (familles-sujets.json) : « relations interspécifiques » est de la famille « animal ». */
  familles?: string[];
  /** Termes proches du même domaine (024) : trouvés seulement en expression entière, ils comptent moitié moins. */
  proches: { n: string; brut: string; mots: number }[];
  /** Traductions des termes proches tirées des étiquettes (« syndicalisme » pour « trade unionism ») : titre seulement. */
  prochesTraduits?: { n: string; brut: string }[];
  /** Empreinte sémantique du sujet (tri par le sens) : undefined tant qu'elle n'a pas été cherchée, null si elle manque
   *  encore (calculée par la tâche des empreintes ; le tri s'en passe en attendant). */
  vec?: Float32Array | null };

const porteursDe = (n: string) => n.split(' ').filter(m => m.length > 2 && !VIDES.has(m));
/** Un sujet et ses équivalents (synonymes, traductions). Le contexte sert à lever l'ambiguïté d'un mot isolé :
 *  les mots porteurs des expressions équivalentes (pour « genre » : sexe, femmes…), sauf les traductions du mot lui-même. */
// Tests à l'aveugle T8 et T9 (01/12/2026) : la case des lointains et la liste des masqués mettaient 6 à 10 s. Mesuré : le
// tri d'un profil de 8 sujets prenait 2,5 à 3 s, dont 2,5 s à comparer des objets Sujet neufs (relus en base à chaque page)
// aux 8 300 événements, la mémoire de correspond() étant attachée à l'objet. Le même sujet (mot, équivalents, proches)
// rend désormais le même objet d'une page à l'autre : 30 ms au lieu de 2,5 s une fois la mémoire remplie.
const sujetsConnus = new Map<string, Sujet>();
function memoSujet(cle: string, f: () => Sujet) {
  let s = sujetsConnus.get(cle);
  if (!s) { if (sujetsConnus.size > 4000) sujetsConnus.clear(); s = f(); sujetsConnus.set(cle, s); }
  return s;
}
export function construireSujet(mot: string, expansions: string[] = [], proches: string[] = []): Sujet {
  return memoSujet(JSON.stringify([mot, expansions ?? [], proches ?? []]), () => construireSujet0(mot, expansions ?? [], proches ?? []));
}
function construireSujet0(mot: string, expansions: string[], proches: string[]): Sujet {
  const affichage = new Map<string, string>();
  for (const t of [mot, ...expansions]) { const n = normaliser(t); if (n.length > 1 && !affichage.has(n)) affichage.set(n, t); }
  const termes = [...affichage.keys()].map(n => { const porteurs = porteursDe(n); return { n, porteurs, forts: porteurs.filter(m => !GENERIQUES.has(m)) }; });
  const seuls = new Set(termes.filter(t => t.porteurs.length <= 1).flatMap(t => t.porteurs.map(racine)));
  const contexte = new Set(termes.filter(t => t.porteurs.length >= 2).flatMap(t => t.forts.map(racine)).filter(r => !seuls.has(r) && r.length > 3));
  const pris = new Set(affichage.keys());
  const pro = proches.map(t => ({ n: normaliser(t), brut: t })).filter(x => x.n.length > 3 && !pris.has(x.n) && (pris.add(x.n), true))
    // Passe 2 (P2) : « case study », proche de « méthodes qualitatives », ramenait un webinaire sur les PFAS : un proche fait
    // seulement de mots généraux ne porte pas de sens.
    .map(x => ({ ...x, mots: porteursDe(x.n).length })).filter(x => x.mots >= 2 && porteursDe(x.n).some(m => !GENERIQUES.has(m)));   // un mot seul ramène trop de bruit (« écoconception » pour « chimie verte »)
  const n0 = normaliser(mot);
  const familles = FAMILLES.familles.filter(f => f.sujets.some(t => dans(n0, t))).map(f => f.nom);
  return { mot, termes, affichage, contexte, proches: pro, ...(familles.length ? { familles } : {}) };
}

// ---------- Familles de sujets (tests à l'aveugle T8 et T9, 01/12/2026) ----------
// « Humanités et Animalités » (IHRIM, Saint-Étienne), « Commensalité hommes-animaux », « Multispecies Justice » : aucun ne
// contenait les mots d'« animal studies », de « relations interspécifiques » ou d'« animal turn », et tous manquaient à un
// historien et une anthropologue des relations humains-animaux. Une famille réunit les sujets d'un même champ et les mots qui
// le signalent : un terme fort (« animalités », « hommes-animaux », « multispecies ») suffit dans le titre ou les mots-clés de
// la source ; un terme faible (« animaux », « wildlife », « oiseaux ») seulement si l'événement relève des sciences humaines
// et pas des sciences de la nature (« Learning and reasoning in humans, animals, and machines » est de sciences cognitives).
// Les étiquettes du modèle servent seulement de repère de discipline, jamais de preuve du sujet.
type TrouveFamille = { terme: string; ou: 'titre' | 'mots_cles'; fort?: boolean };
const familleMemo = new WeakMap<object, Map<string, TrouveFamille>>();
/** Le passage du titre (ou d'un mot-clé de source) qui correspond à un terme normalisé, tel qu'il est écrit. */
function passageBrut(brut: string, n: string) {
  const mots = brut.split(/[\s'’\-–—/:,;.«»"“”()\[\]!?]+/u).filter(Boolean);
  const cible = n.split(' ');
  for (let i = 0; i + cible.length <= mots.length; i++) {
    const tranche = mots.slice(i, i + cible.length);
    if (normaliser(tranche.join(' ')) === n) return tranche.join(cible.length > 1 && /humain|homme|human|mensch|tier/.test(n) ? '-' : ' ');
  }
  return n;
}
export function famillesDe(e: Evenement, ch: Champs): Map<string, TrouveFamille> {
  const deja = familleMemo.get(ch); if (deja) return deja;
  const res = new Map<string, TrouveFamille>();
  const titre = ch.titre, themes = ch.mots_cles;
  const tout = ` ${titre} ${themes} ${ch.etiquettes.replace(/\|/g, ' ')} ${ch.resume} `;
  const shs = FAMILLES.shs.some(t => dans(tout, t));
  const hors = FAMILLES.hors_shs.some(t => dans(tout, t));
  // Un terme faible dans les mots-clés de la source ne compte que si elle en pose peu (Echosciences pose « abeilles » sur un
  // symposium d'électronique durable) et hors rubrique du site.
  const themesCourts = ch.themes.length <= 5 ? ch.themes.filter(th => !ch.rubriques?.has(th)).join(SEP) : '';
  for (const f of FAMILLES.familles as { nom: string; forts: string[]; faibles: string[]; exclus: string[]; reperes?: string[] }[]) {
    if (f.exclus.some(x => dans(titre, x) || dans(themes, x))) continue;
    const chercher = (liste: string[], mc: string): TrouveFamille | null => {
      const t = liste.find(x => dans(titre, x)); if (t) return { terme: passageBrut(e.titre, t), ou: 'titre' };
      const m = liste.find(x => dans(mc, x)); if (m) return { terme: passageBrut(e.themes.join(' ; '), m), ou: 'mots_cles' };
      return null;
    };
    // Repères propres à la famille (« rural » : seulement en histoire ou en archéologie), sinon ceux des sciences humaines.
    const repere = f.reperes ? f.reperes.some(t => dans(tout, t)) : shs;
    const ff = chercher(f.forts, themes);
    const fa = !ff && repere && !hors ? chercher(f.faibles, themesCourts) : null;
    // Un terme faible du titre (« wildlife ») confirmé par un terme fort dans les étiquettes tirées du contenu (« relations
    // humains animaux ») compte comme fort ; les étiquettes seules ne suffisent jamais.
    const etiq = ch.etiquettes.replace(/\|/g, ' ');
    const r = ff ? { ...ff, fort: true } : fa && fa.ou === 'titre' && f.forts.some(x => dans(etiq, x)) ? { ...fa, fort: true } : fa;
    if (r) res.set(f.nom, r);
  }
  familleMemo.set(ch, res);
  return res;
}

export async function sujetsDe(c: pg.PoolClient, userId: string): Promise<Sujet[]> {
  const r = await c.query(`select mot, expansions, proches from mots_cles where user_id = $1 and liste = 'privilegier' order by id`, [userId]);
  // D8 (tests C1, 14/12/2026) : « rénovation urbaine 4 à venir » à l'accueil puis 0 dans l'agenda. Le compteur de l'accueil
  // reprenait les traductions déjà calculées pour le même sujet sur un autre compte (023), l'agenda attendait les siennes.
  // Tant qu'un sujet n'a pas encore ses traductions, l'agenda reprend les mêmes, comme le compteur.
  const sans = r.rows.filter(x => !x.expansions?.length).map(x => x.mot as string);
  // Seulement pour un rôle qui a le droit d'appeler la fonction (role_app) : une erreur annulerait la transaction en cours.
  if (sans.length && (await c.query(`select coalesce(has_function_privilege(to_regprocedure('app.expansions_connues(text[])'), 'execute'), false) ok`)).rows[0]?.ok) {
    try {
      for (const x of (await c.query('select mot, expansions, proches from app.expansions_connues($1)', [sans])).rows)
        for (const row of r.rows) if (!row.expansions?.length && normaliser(row.mot) === normaliser(x.mot)) { row.expansions = x.expansions; if (!row.proches?.length) row.proches = x.proches; }
    } catch (e) { console.error('expansions connues :', (e as Error).message); }
  }
  return r.rows.map(x => construireSujet(x.mot, x.expansions, x.proches ?? []));
}

export type Champs = { titre: string; resume: string; mots_cles: string; themes: string[]; etiquettes: string; tout: Set<string>; propres: Set<string>;
  /** Mots-clés que le site de l'événement pose sur la plupart de ses annonces (rubrique, pas information). */
  rubriques?: Set<string>;
  r: { titre: string[]; resume: string[]; themes: string[][] } };
/** Noms propres du résumé : mots en capitale au milieu d'une phrase (« Spinoza », « Fukushima »), hors noms d'organisateurs.
 *  Ignoré si le texte met des capitales partout (titres à l'anglaise). */
function nomsPropres(brut: string) {
  const res = new Set<string>();
  const mots = brut.split(/\s+/).filter(Boolean);
  const cap = (w: string) => /^\p{Lu}/u.test(w.replace(/^[«"“(\[]+/, '').replace(/^\p{L}{1,2}['’]/u, ''));
  if (mots.length > 6 && mots.filter(cap).length / mots.length > 0.4) return res;
  for (let i = 1; i < mots.length; i++) {
    if (/[.!?…:»"]$/.test(mots[i - 1])) continue;
    const w = mots[i].replace(/^[«"“(\[]+/, '').replace(/^\p{L}{1,2}['’]/u, '');
    if (/^\p{Lu}/u.test(w)) for (const n of normaliser(w).split(' ')) if (n.length > 2) res.add(racine(n));
  }
  return res;
}
export const champsDe = (e: Evenement): Champs => {
  const titre = normaliser(sansInstitutions(e.titre)), resumeBrut = sansInstitutions(e.resume), resume = normaliser(resumeBrut);
  const themes = e.themes.map(normaliser).filter(Boolean);
  // Étiquettes tirées du titre et du résumé (etiqueter.ts) : servent à confirmer un mot-clé de source, jamais seules.
  const etiquettes = ' ' + (e.etiquettes ?? []).map(normaliser).join(' | ') + ' ';
  return assemblerChamps(titre, resume, themes, etiquettes, nomsPropres(resumeBrut));
};
/** Fin de champsDe, à partir des textes normalisés : aussi utilisée pour les champs rangés dans l'instantané (preDe). */
function assemblerChamps(titre: string, resume: string, themes: string[], etiquettes: string, propres: Set<string>): Champs {
  const tout = new Set(`${titre} ${resume} ${themes.join(' ')}`.split(' ').map(racine));
  const rac = (x: string) => x.split(' ').map(racine);
  return { titre, resume, mots_cles: themes.join(SEP), themes, etiquettes, tout, propres,
    r: { titre: rac(titre), resume: rac(resume), themes: themes.map(rac) } };
}

// Préparation rangée dans l'instantané (08/12/2026, lenteur du premier /agenda d'une instance neuve, ETAT-DE-L-ART.md
// « Premier /agenda à froid ») : les textes normalisés de champsDe et la table des traductions (traductionsDe) ne dépendent
// que des événements ; collecte/instantane.ts les calcule avec CES fonctions (preCalculer) et les range dans l'instantané.
// Gardes, pour qu'un instantané ancien ou un code changé ne fausse rien : version VERSION_PRE ; empreinte du code de ce
// fichier (pre.code), comparée au build par collecte/instantane-telecharger.mjs, qui retire la préparation si elle diffère ;
// même nombre d'événements ; 32 événements recalculés à la lecture, qui doivent donner exactement les mêmes champs ;
// traductions reprises seulement si la liste du jour est celle de l'instantané. Sinon, calcul à la volée, comme avant.
// TRI_PRECALCUL=off la coupe. À incrémenter dès que champsDe, nomsPropres, normaliser, racine, sansInstitutions ou
// traductionsDe changent de résultat.
export const VERSION_PRE = 1;
export function preCalculer(evenements: Evenement[], code: string): NonNullable<Instantane['pre']> {
  return {
    version: VERSION_PRE, code, n: evenements.length,
    champs: evenements.map(e => { const c = champsDe(e); return [c.titre, c.resume, c.themes, c.etiquettes, [...c.propres]]; }),
    traductions: [...traductionsDe(evenements.map(e => ({ e }) as Donnees['prep'][number]))],
  };
}
const empreinteChamps = (c: Champs) => JSON.stringify([c.titre, c.resume, c.mots_cles, c.themes, c.etiquettes, [...c.tout], [...c.propres], c.r, c.rubriques ? [...c.rubriques] : null]);
type PreLu = { champs: (e: Evenement) => Champs | null; traductions: () => Map<string, string> };
const preMemo = new WeakMap<object, PreLu | null>();
function preDe(inst: Instantane): PreLu | null {
  if (preMemo.has(inst)) return preMemo.get(inst)!;
  const t0 = performance.now();
  let r: PreLu | null = null, raison = '';
  const p = inst.pre;
  try {
    if (process.env.TRI_PRECALCUL === 'off') raison = 'coupée (TRI_PRECALCUL=off)';
    else if (!p) raison = 'absente de l\'instantané';
    else if (p.version !== VERSION_PRE) raison = `version ${p.version} (attendue ${VERSION_PRE})`;
    else if (p.n !== inst.evenements.length || p.champs.length !== p.n) raison = `préparation pour ${p.n} événements (${p.champs.length} champs), instantané de ${inst.evenements.length}`;
    else {
      const index = new Map(inst.evenements.map((e, i) => [e.id, i]));
      const lire = (e: Evenement) => {
        const i = index.get(e.id); if (i === undefined) return null;
        const s = p.champs[i];
        return assemblerChamps(s[0], s[1], s[2], s[3], new Set(s[4]));
      };
      const k = Math.min(32, p.n);
      for (let j = 0; j < k; j++) {
        const e = inst.evenements[Math.floor(j * p.n / k)];
        if (empreinteChamps(champsDe(e)) !== empreinteChamps(lire(e)!)) throw new Error(`champs de ${e.id} différents du calcul`);
      }
      r = { champs: lire, traductions: () => new Map(p.traductions) };
    }
  } catch (e) { r = null; raison = (e as Error).message; }
  if (r) console.log(`[tri] préparation de l'instantané reprise (${p!.n} événements, contrôle en ${Math.round(performance.now() - t0)} ms)`);
  else console.warn(`[tri] préparation de l'instantané non reprise : ${raison} ; calcul à la volée`);
  preMemo.set(inst, r);
  return r;
}

/** L'expression entière, sauf si un qualifiant en change le sens (« guerre » suivi de « froide »). */
function expressionDans(texte: string, n: string) {
  if (!dans(texte, n)) return false;
  const apres = (' ' + texte + ' ').split(' ' + n + ' ').slice(1).map(x => x.split(' ')[0]);
  return apres.some(m => !QUALIFIANTS.has(m));
}
/** Tous les mots porteurs, au singulier comme au pluriel, à moins de 8 mots les uns des autres. */
function rapproches(mots: string[], forts: string[]) {
  const pos = forts.map(f => { const r = racine(f); return mots.flatMap((m, i) => (m === r ? [i] : [])); });
  if (pos.some(p => !p.length)) return false;
  return pos[0].some(i => pos.slice(1).every(p => p.some(j => Math.abs(j - i) <= 8)));
}

/** Un sujet correspond s'il figure (lui ou un équivalent strict) dans le TEXTE VISIBLE de l'événement : titre, résumé
 *  ou mots-clés de la source. Une expression : entière, ou tous ses mots porteurs non génériques proches les uns des autres.
 *  Un mot isolé (« genre », « droit », « patrimoine ») : seulement s'il est un mot-clé de la source à lui seul, s'il est
 *  employé comme nom propre, ou si le texte contient aussi un mot du même sens (contexte). Les étiquettes de l'IA ne
 *  suffisent jamais. Renvoie ce qui a été trouvé et où, pour l'afficher. */
type Trouve = { ou: 'titre' | 'resume' | 'mots_cles' | 'sens'; terme: string; partiel: boolean; proche?: boolean } | null;
const memo = new WeakMap<Sujet, WeakMap<Champs, Trouve>>();
// Lenteur de /agenda (07/12/2026, 13 s mesurées chez une vraie utilisatrice) : sur une instance neuve (chaque déploiement,
// chaque instance réveillée) ou pour des sujets jamais vus, correspondre() passait sur les 9 600 événements pour chaque
// sujet, 2,7 s de calcul en local. Chacune de ses voies de réussite exige, pour un terme du sujet, que TOUS ses mots forts
// (ou tous ses mots, s'il n'a que des mots généraux) figurent par leur racine dans les mots de l'événement (champs.tout :
// titre, résumé et mots-clés de la source) : expression entière, mot-clé de source égal au terme, mots porteurs rapprochés,
// mots répartis entre titre et mots-clés ; un terme proche, en expression entière, exige tous ses mots. Si aucun terme ni
// proche ne remplit cette condition, la réponse est forcément null : on la donne sans passer par correspondre().
// Exactitude vérifiée sur tous les sujets réels contre tout l'agenda (travail/lenteur/prefiltre.ts, mêmes réponses).
// TRI_PREFILTRE=off le coupe.
const PREFILTRE = process.env.TRI_PREFILTRE !== 'off';
const clesMemo = new WeakMap<Sujet, string[][]>();
function clesDe(s: Sujet) {
  let k = clesMemo.get(s);
  if (!k) {
    const mots = (n: string) => n.split(' ').filter(Boolean);
    k = [...s.termes.map(t => (t.forts.length ? t.forts : mots(t.n)).map(racine)), ...(s.proches ?? []).map(p => mots(p.n).map(racine))].filter(x => x.length);
    clesMemo.set(s, k);
  }
  return k;
}
// ---------- Sujets des inscrits calculés au build (22/12/2026, décision D5 ; cadrage/reprise-22-12/build.md) ----------
// Le premier /agenda d'un profil sur une instance neuve coûtait encore 1,5 à 2,6 s de tri : correspond() et similarite()
// passaient chaque sujet du profil sur les 9 700 fiches, et leur mémoire vit dans l'instance. collecte/etat-prepare.ts lit
// au build les sujets et disciplines des inscrits réels (textes dédupliqués, sans lien avec les personnes), calcule ces
// réponses avec les fonctions ci-dessus et les range dans l'état préparé. L'instance les retrouve par le CONTENU du sujet
// (cleContenuSujet : tout ce que correspond() lit) et par la fiche de l'état (même objet Champs). Un sujet inconnu au build,
// une fiche relue depuis, une empreinte de sujet ou de fiche différente : calcul habituel. ETAT_SUJETS=off au build les coupe.
export type SujetsPrecalcules = {
  /** Clé de contenu du sujet -> rang de la fiche dans l'état -> correspondance (absente : null). */
  corr: Map<string, Map<number, NonNullable<Trouve>>>;
  /** Octets de l'empreinte du sujet (base64) -> similarité avec chaque fiche, dans l'ordre de l'état (NaN : pas d'empreinte). */
  sens: Map<string, Float64Array>;
};
let sujetsPre: { rang: WeakMap<Champs, number>; vecs: (Int8Array | null | undefined)[]; corr: SujetsPrecalcules['corr']; sens: SujetsPrecalcules['sens'];
  parSujet: WeakMap<Sujet, Map<number, NonNullable<Trouve>> | null>; parVec: WeakMap<Float32Array, Float64Array | null> } | null = null;
const clesContenu = new WeakMap<Sujet, string>();
/** Tout ce dont dépend correspond() pour un sujet (l'empreinte sémantique à part). Deux sujets de même clé y répondent pareil. */
export function cleContenuSujet(s: Sujet): string {
  let k = clesContenu.get(s);
  if (k === undefined) {
    k = JSON.stringify([s.mot, s.termes, [...s.affichage], [...s.contexte], s.proches ?? [], s.prochesTraduits ?? null, s.familles ?? null, !!s.domaine]);
    clesContenu.set(s, k);
  }
  return k;
}
const cleVec = (v: Float32Array) => Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64');
function corrPrecalculee(s: Sujet) {
  const x = sujetsPre!; let r = x.parSujet.get(s);
  if (r === undefined) { r = x.corr.get(cleContenuSujet(s)) ?? null; x.parSujet.set(s, r); }
  return r;
}
function sensPrecalcule(v: Float32Array) {
  const x = sujetsPre!; let r = x.parVec.get(v);
  if (r === undefined) { const a = x.sens.get(cleVec(v)); r = a && a.length === x.vecs.length ? a : null; x.parVec.set(v, r); }
  return r;
}
function amorcerSujets(prep: Donnees['prep'], p: SujetsPrecalcules | null | undefined) {
  sujetsPre = null;
  if (!p || !(p.corr instanceof Map) || !(p.sens instanceof Map)) return;
  const rang = new WeakMap<Champs, number>();
  prep.forEach((x, i) => rang.set(x.champs, i));
  sujetsPre = { rang, vecs: prep.map(x => x.vec), corr: p.corr, sens: p.sens, parSujet: new WeakMap(), parVec: new WeakMap() };
}
/** Pour collecte/etat-prepare.ts : les réponses de correspond() et de similarite() pour ces sujets sur la liste préparée
 *  (sujets avec leurs traductions, comme classerA2 les emploie, et tels quels). vecs : empreintes lues dans la base. */
export function _sujetsPourEtat(d: Donnees, sujets: Sujet[]): SujetsPrecalcules {
  sujetsPre = null;
  const corr: SujetsPrecalcules['corr'] = new Map(), sens: SujetsPrecalcules['sens'] = new Map();
  for (const s0 of sujets) {
    for (const s of new Set([s0, avecTraductions(d, s0)])) {
      const k = cleContenuSujet(s);
      if (corr.has(k)) continue;
      const m = new Map<number, NonNullable<Trouve>>();
      d.prep.forEach((x, i) => { const r = correspond(s, x.champs); if (r) m.set(i, r); });
      corr.set(k, m);
    }
    if (s0.vec && !sens.has(cleVec(s0.vec))) sens.set(cleVec(s0.vec), Float64Array.from(d.prep, x => similarite(s0.vec, x) ?? NaN));
  }
  return { corr, sens };
}
export function correspond(s: Sujet, ch: Champs): Trouve {
  // 22/12/2026 : réponse calculée au build pour ce sujet et cette fiche de l'état préparé (sujetsPrecalcules).
  if (sujetsPre) {
    const pre = corrPrecalculee(s);
    if (pre) { const i = sujetsPre.rang.get(ch); if (i !== undefined) return pre.get(i) ?? null; }
  }
  let m = memo.get(s);
  if (!m) { m = new WeakMap(); memo.set(s, m); }
  if (m.has(ch)) return m.get(ch)!;
  if (PREFILTRE && !clesDe(s).some(l => l.every(k => ch.tout.has(k)))) { m.set(ch, null); return null; }
  const r = correspondre(s, ch) ?? procheDans(s, ch);
  m.set(ch, r);
  return r;
}
/** Le sujet (ou un équivalent) figure dans les étiquettes tirées du contenu ; sans étiquettes, on garde le mot-clé. */
function confirme(s: Sujet, ch: Champs) {
  if (ch.etiquettes.trim() === '') return true;
  return s.termes.some(t => ch.etiquettes.includes(' ' + t.n + ' ') || ch.etiquettes.includes(' ' + t.n + ' |') || ch.etiquettes.includes('| ' + t.n + ' '));
}
/** Tri par le sens : comme confirme, mais seulement par un terme précis (une expression, ou un mot long qui n'est ni
 *  générique ni trop large) : « La nation et le droit » portait l'étiquette « droit », qu'un équivalent de « droit
 *  américain » reprenait tel quel. */
function confirmeExact(s: Sujet, ch: Champs) {
  if (!ch.etiquettes.trim()) return false;
  return s.termes.some(t => (t.porteurs.length >= 2 || (t.porteurs.length === 1 && t.n.length >= 6 && !GENERIQUES.has(t.n) && !TROP_LARGES.has(t.n)))
    && (ch.etiquettes.includes(' ' + t.n + ' ') || ch.etiquettes.includes(' ' + t.n + ' |') || ch.etiquettes.includes('| ' + t.n + ' ')));
}
/** D2 (tests C1, 14/12/2026) : le terme du sujet (expression, ou mot long et précis) écrit en entier dans les étiquettes tirées
 *  du contenu, ou null. Même exigence que confirmeExact, avec en plus l'exclusion des mots ambigus. */
// D16 (tests C1, 14/12/2026) : « Calcul… » 14 s dans les réglages. Profil CPU du build de production : etiquetteExacte prenait
// 2,4 s par appel de /api/compter (une recherche de texte par terme, par sujet et par événement, à chaque classement). Les
// termes précis d'un sujet sont calculés une fois, les mots des étiquettes d'un événement aussi, et un terme dont un mot
// manque aux étiquettes est écarté sans chercher la chaîne (même réponse : la chaîne contient forcément tous ses mots).
const precisMemo = new WeakMap<Sujet, { t: Terme; mots: string[] }[]>();
const motsEtiquettes = new WeakMap<Champs, Set<string>>();
function etiquetteExacte(s: Sujet, ch: Champs): Terme | null {
  if (!ch.etiquettes.trim()) return null;
  let precis = precisMemo.get(s);
  if (!precis) {
    precis = s.termes.filter(t => t.porteurs.length >= 2 || (t.porteurs.length === 1 && t.n.length >= 6 && !GENERIQUES.has(t.n) && !TROP_LARGES.has(t.n) && !motAmbigu(t.n)))
      .map(t => ({ t, mots: t.n.split(' ').filter(Boolean) }));
    precisMemo.set(s, precis);
  }
  if (!precis.length) return null;
  let mots = motsEtiquettes.get(ch);
  if (!mots) { mots = new Set(ch.etiquettes.split(/[\s|]+/).filter(Boolean)); motsEtiquettes.set(ch, mots); }
  for (const { t, mots: m } of precis) {
    if (!m.every(w => mots!.has(w))) continue;
    if (ch.etiquettes.includes(' ' + t.n + ' ') || ch.etiquettes.includes(' ' + t.n + ' |') || ch.etiquettes.includes('| ' + t.n + ' ')) return t;
  }
  return null;
}
/** D2 : le mot le plus rare d'une expression du sujet (deux mots forts au moins), présent par sa racine dans le titre, le
 *  résumé ou les mots-clés de l'événement. Sert seulement à confirmer un rapprochement par le sens très serré. Mesuré sur les
 *  profils C1 : un mot fort quelconque laissait passer « archives » pour « archives notariales » et « carbone » pour
 *  « tarification du carbone » ; le plus rare (« notariales », « tarification ») est celui qui porte le sujet. */
function motFortPartage(d: Donnees, s: Sujet, ch: Champs) {
  if (!freqCache || freqCache.prep !== d.prep) freqCache = { prep: d.prep, f: frequencesRacines(d.prep) };
  const f = freqCache.f;
  return s.termes.some(t => {
    const forts = t.forts.filter(m => m.length >= 4);
    if (forts.length < 2) return false;
    const rare = forts.map(racine).sort((a, b) => (f.get(a) ?? 0) - (f.get(b) ?? 0))[0];
    return ch.tout.has(rare) && !GENERIQUES.has(rare) && !TROP_LARGES.has(rare);
  });
}
/** P4-02 (passe 4, 02/12/2026) : le sujet, un de ses équivalents ou un de ses termes proches figure en entier dans le titre
 *  ou dans les étiquettes tirées du contenu. Sert à la présélection des paires à juger (collecte/juger.ts) : le séminaire
 *  PhilBio (étiquette « philosophie de la biologie ») ou « Les territoires du syndicalisme » (étiquette « histoire du
 *  syndicalisme ») n'étaient ni parmi les 50 plus proches par le sens ni trouvés par les règles, donc jamais jugés. */
export function sujetDansTitreOuEtiquettes(s: Sujet, ch: Champs) {
  const etiq = (n: string) => ch.etiquettes.includes(' ' + n + ' ') || ch.etiquettes.includes(' ' + n + ' |') || ch.etiquettes.includes('| ' + n + ' ');
  // Un terme d'un seul mot court ou général (« travail », « animal ») n'est pas un indice : seulement une expression ou un mot précis.
  const precis = (t: Terme) => t.porteurs.length >= 2 || (t.n.length >= 6 && !GENERIQUES.has(t.n) && !TROP_LARGES.has(t.n) && !AMBIGUS.has(t.n));
  return s.termes.some(t => precis(t) && (expressionDans(ch.titre, t.n) || etiq(t.n)))
    || (s.proches ?? []).some(p => expressionDans(ch.titre, p.n) || etiq(p.n));
}
/** Pour une correspondance partielle, on montre les mots réellement trouvés, jamais l'expression entière qui n'y est pas. */
function motsTrouves(s: Sujet, t: Terme) {
  const brut = s.affichage.get(t.n) ?? t.n;
  const mots = brut.split(/\s+/).filter(w => t.forts.includes(normaliser(w)));
  return mots.length >= 2 ? mots.join(' » + « ') : brut;
}
/** Terme proche (024) : l'expression entière (deux mots porteurs au moins), dans le titre, le résumé ou un mot-clé de la source. */
function procheDans(s: Sujet, ch: Champs): Trouve {
  for (const p of s.proches ?? []) {
    if (expressionDans(ch.titre, p.n)) return { ou: 'titre', terme: p.brut, partiel: false, proche: true };
    if (ch.themes.some(th => expressionDans(th, p.n))) return { ou: 'mots_cles', terme: p.brut, partiel: false, proche: true };
    if (expressionDans(ch.resume, p.n)) return { ou: 'resume', terme: p.brut, partiel: false, proche: true };
  }
  return null;
}
function correspondre(s: Sujet, ch: Champs): Trouve {
  const ctx = [...s.contexte].some(r => ch.tout.has(r));
  // Les mots-clés de la source avant le résumé : un domaine posé en mot-clé (« droit du travail ») pèse plus que le même
  // terme glissé dans un résumé (test à l'aveugle T7 : le séminaire de droit du travail d'Oxford n'était trouvé que « dans le résumé »).
  for (const ou of ['titre', 'mots_cles', 'resume'] as const) {
    for (const t of s.termes) {
      const terme = s.affichage.get(t.n) ?? t.n;
      if (t.porteurs.length <= 1) {
        const u = t.porteurs[0] ?? t.n;
        // Passe 2 (P3) : « épistémologie » dans le titre d'une soutenance (« … : épistémologie, éthique, IA de confiance ») ne
        // comptait pas, faute d'un mot du même sens dans le texte. Un mot long, peu ambigu, dans le titre, que les étiquettes
        // tirées du contenu reprennent, suffit (avant le mot-clé de la source : le titre dit mieux où il a été trouvé).
        if (ou === 'titre' && !s.domaine && t.n.length >= 8 && !GENERIQUES.has(u) && !TROP_LARGES.has(u) && !motAmbigu(u) && expressionDans(ch.titre, t.n) && ch.etiquettes.trim() && confirme(s, ch)) return { ou, terme, partiel: false };
        // Un mot-clé de source seul (« patrimoine », « IA » posés en nuage sur toute une rubrique) ne suffit que si le
        // contenu le confirme : les étiquettes tirées du titre et du résumé contiennent le sujet ou un équivalent (test du 29/11/2026).
        // P4-03 : un mot ambigu posé seul en mot-clé ne suffit qu'avec un mot du même sens dans le texte (contexte).
        if (ch.themes.includes(t.n) && confirme(s, ch) && (!motAmbigu(u) || ctx)) return { ou: 'mots_cles' as const, terme, partiel: false };
        if (ou === 'mots_cles') continue;
        if (!expressionDans(ch[ou], t.n)) continue;
        if (ctx || (ou === 'resume' && ch.propres.has(racine(u)))) return { ou, terme, partiel: false };
        continue;
      }
      if (ou === 'mots_cles') {
        for (const th of ch.themes) {
          if (expressionDans(th, t.n)) return { ou, terme, partiel: false };
          if (t.forts.length >= 2 && t.forts.some(f => !motAmbigu(f)) && rapproches(ch.r.themes[ch.themes.indexOf(th)], t.forts)) return { ou, terme: motsTrouves(s, t), partiel: true };
        }
        continue;
      }
      if (expressionDans(ch[ou], t.n)) return { ou, terme, partiel: false };
      // P4-03 : des mots épars tous ambigus (« plateformes » et « numériques », « education » et « policy ») ne suffisent pas.
      if (t.forts.length >= 2 && t.forts.some(f => !motAmbigu(f)) && rapproches(ch.r[ou], t.forts)) return { ou, terme: motsTrouves(s, t), partiel: true };
    }
  }
  // Test à l'aveugle T6 : « droit américain » et le colloque « L'Indépendance américaine » (mots-clés de la source : « droit
  // constitutionnel », « États-Unis »). Les mots porteurs répartis entre le titre et les mots-clés de la source, deux champs
  // courts et choisis, valent une correspondance partielle, rangée au titre si l'un d'eux y est. Jamais le résumé.
  for (const t of s.termes) {
    if (t.forts.length < 2 || t.forts.every(f => motAmbigu(f))) continue;
    const dansTitre = t.forts.map(f => ch.r.titre.includes(racine(f)));
    if (!dansTitre.some(Boolean)) continue;
    if (t.forts.every((f, i) => dansTitre[i] || ch.r.themes.some(th => th.includes(racine(f))))) return { ou: 'titre', terme: motsTrouves(s, t), partiel: true };
  }
  return null;
}

// ---------- Langue du titre (tests à l'aveugle du 01/12/2026) ----------

// La langue enregistrée est souvent celle du RÉSUMÉ que la recherche web a rédigé (en français), pas celle de l'événement :
// un colloque en roumain à Chișinău ou un exposé en anglais à Oxford portaient « FR ». On la lit dans le titre, par ses
// mots outils et ses lettres propres ; sans indice net, la langue enregistrée reste.
const OUTILS: Record<string, string[]> = {
  fr: ['le', 'la', 'les', 'des', 'du', 'de', 'et', 'une', 'un', 'pour', 'dans', 'sur', 'au', 'aux', 'est', 'par', 'avec', 'entre', 'quelle', 'quel'],
  en: ['the', 'of', 'and', 'in', 'for', 'on', 'with', 'to', 'an', 'is', 'from', 'at', 'by', 'what', 'how', 'why', 'its', 'their', 'between', 'towards',
    // Passe 2 (P3) : « Zagreb Applied Ethics Conference (ZAEC) 2027 », « CEPE 2027 » portaient « FR » : des mots propres à l'anglais.
    'conference', 'workshop', 'lecture', 'seminar', 'symposium', 'annual', 'ethics', 'artificial', 'scientific', 'theories'],
  de: ['der', 'die', 'das', 'und', 'für', 'mit', 'von', 'im', 'zur', 'zum', 'den', 'des', 'ein', 'eine', 'auf', 'über', 'ist', 'zwischen'],
  es: ['el', 'los', 'las', 'del', 'y', 'para', 'con', 'en', 'una', 'por', 'sobre', 'entre', 'su', 'sus'],
  it: ['il', 'lo', 'gli', 'della', 'delle', 'dei', 'degli', 'e', 'per', 'con', 'una', 'nel', 'nella', 'sul', 'tra', 'fra', 'di', 'del'],
  pt: ['o', 'os', 'as', 'do', 'da', 'dos', 'das', 'e', 'para', 'com', 'uma', 'em', 'no', 'na', 'entre', 'sobre'],
  ro: ['și', 'în', 'pentru', 'privind', 'asupra', 'ale', 'al', 'cu', 'din', 'la', 'a', 'unei', 'unui'],
};
const LETTRES: [RegExp, string, number][] = [[/[șță]/u, 'ro', 3], [/[őű]/u, 'hu', 3], [/[ãõ]/u, 'pt', 2], [/ñ/u, 'es', 2], [/ß/u, 'de', 2], [/[ąęłńśźż]/u, 'pl', 3], [/[čřůě]/u, 'cs', 3]];
export function langueDuTitre(titre: string): string | null {
  if (/[Ѐ-ӿͰ-Ͽ֐-ۿ぀-ヿ一-鿿]/u.test(titre)) return 'autre';
  const mots = titre.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  const score: Record<string, number> = {};
  for (const [l, liste] of Object.entries(OUTILS)) score[l] = mots.filter(m => liste.includes(m)).length;
  for (const [re, l, n] of LETTRES) if (re.test(titre.toLowerCase())) score[l] = (score[l] ?? 0) + n;
  const tri = Object.entries(score).sort((a, b) => b[1] - a[1]);
  const [l1, s1] = tri[0], s2 = tri[1]?.[1] ?? 0;
  return s1 >= 2 && s1 >= 2 * s2 ? l1 : null;
}


// ---------- Tri par le sens (01/12/2026) ----------
// Décision de Nathan après la passe 2 à l'aveugle (pertinence 3 à 4/10) : les règles mot à mot ratent des événements
// (autre langue, autre formulation) et en laissent passer de faux (un mot-clé de source seul, un homonyme). Chaque événement
// et chaque sujet a une empreinte sémantique calculée par un petit modèle libre, en local ou dans une tâche GitHub, sans API
// (collecte/empreintes, choix et mesures dans ETAT-DE-L-ART.md). La similarité est un indice de plus : elle écarte un
// indice faible qu'elle ne confirme pas, et fait entrer un événement sans mot commun quand elle est forte et que les
// étiquettes tirées du contenu la confirment. Sans empreinte
// (événement arrivé depuis le dernier calcul, sujet tout neuf), les règles seules s'appliquent, comme avant.
export const MODELE_SENS = 'e5-small';
/** Seuils calibrés sur les jugements de spécialiste des tests à l'aveugle (travail/semantique/calibrer.ts). Mesuré : la
 *  similarité brute d'un petit modèle sépare bien un événement du sujet d'un événement quelconque (AUC 0,95), mal un faux ami
 *  d'un vrai voisin (0,61) ; le RANG de l'événement parmi tous ceux de l'agenda pour ce sujet sépare mieux que la valeur.
 *  veto : un indice faible (résumé, mot-clé de la source, mots épars), hors terme proche, ne compte plus si l'événement n'est
 *  pas parmi cette part des plus proches du sujet dans l'agenda (0,02 : les 2 %, environ 170 événements sur 8 400) ;
 *  entree / entreeRang : sans mot commun, l'événement entre s'il est parmi cette part des plus proches (1,2 %, environ 100),
 *  au-dessus de entree, ET si les étiquettes tirées de son contenu nomment le sujet ou un équivalent.
 *  Mesure (10 premiers de 13 listes, T5 à T9 et P1 à P3) : pertinents et voisins 122 -> 127, hors sujet 6 -> 3. */
export const SENS = { veto: 0.02, entree: 0.82, entreeRang: 0.012 };
// Interrupteur : TRI_SENS=off (variable d'environnement) remet les seules règles mot à mot, sans rien redéployer d'autre.
if (process.env.TRI_SENS === 'off') Object.assign(SENS, { veto: Infinity, entree: Infinity, entreeRang: 0 });
/** Clé d'un sujet dans app.empreintes (même calcul que collecte/empreintes/calculer.mjs). */
export const cleSujet = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
let tableVue: { le: number; ok: boolean } | null = null;
async function tableEmpreintes(c: pg.PoolClient) {
  // La migration 032 peut arriver après le déploiement : on revérifie toutes les 10 minutes, sans jamais faire échouer la page.
  if (!tableVue || Date.now() - tableVue.le > 600_000) tableVue = { le: Date.now(), ok: !!(await c.query(`select to_regclass('app.empreintes') t`)).rows[0].t };
  return tableVue.ok;
}
const octets = (b: Buffer) => new Int8Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
// Empreintes des événements gardées d'un rechargement à l'autre : seules les nouvelles ou recalculées sont relues
// (3,3 Mo la première fois, presque rien ensuite ; mesuré en local : 0,4 à 3,7 s pour tout relire selon le réseau). On
// relit les 10 dernières minutes à chaque fois, pour ne pas manquer une écriture encore en cours lors de la lecture précédente.
const vecsEv = new Map<string, Int8Array>();
let vecsDepuis = '1970-01-01';
let vecsInstantane: string | null = null;   // date de l'instantané dont viennent les empreintes gardées
async function chargerEmpreintesEvenements(c: pg.PoolClient, prep: Donnees['prep'], inst: Instantane | null) {
  // Instantané (01/12/2026, alerte Neon) : empreintes lues sur le disque de la fonction, rien dans Neon.
  if (inst && inst.modele === MODELE_SENS && inst.vecteurs.size) {
    if (vecsInstantane !== inst.genere_le) { vecsEv.clear(); for (const [k, v] of inst.vecteurs) vecsEv.set(k, v); vecsInstantane = inst.genere_le; vecsDepuis = inst.vecteurs_depuis; }
  } else {
    if (vecsInstantane) { vecsInstantane = null; vecsDepuis = '1970-01-01'; vecsEv.clear(); }
    await chargerEmpreintesNeon(c);
  }
  for (const x of prep) { const v = vecsEv.get(x.e.id) ?? null; if (x.vec !== v) x.vec = v; }
}
async function chargerEmpreintesNeon(c: pg.PoolClient) {
  if (!(await tableEmpreintes(c))) return;
  const r = await c.query(`select cle, vecteur, to_char(maj_le - interval '10 minutes', 'YYYY-MM-DD"T"HH24:MI:SS.USOF') le from app.empreintes
    where genre = 'evenement' and modele = $1 and maj_le > $2::timestamptz order by maj_le`, [MODELE_SENS, vecsDepuis]);
  for (const x of r.rows) vecsEv.set(x.cle, octets(x.vecteur));
  if (r.rows.length) vecsDepuis = r.rows[r.rows.length - 1].le;
}
/** Empreintes des sujets et des domaines (calculées par la tâche des empreintes à partir du texte seul). */
export async function chargerEmpreintesSujets(c: pg.PoolClient, sujets: Sujet[]) {
  const manque = sujets.filter(s => !s.vec);
  if (!manque.length || !(await tableEmpreintes(c))) return;
  const r = await c.query(`select cle, vecteur from app.empreintes where genre = 'sujet' and modele = $1 and cle = any($2)`, [MODELE_SENS, [...new Set(manque.map(s => cleSujet(s.mot)))]]);
  const m = new Map(r.rows.map(x => [x.cle as string, x.vecteur as Buffer]));
  for (const s of manque) { const b = m.get(cleSujet(s.mot)); s.vec = b ? Float32Array.from(octets(b), v => v / 127) : null; }
}
const simMemo = new WeakMap<Float32Array, WeakMap<object, number>>();
const triMemo = new WeakMap<Float32Array, { prep: object; tri: Float32Array }>();
/** Rang d'une similarité parmi celles du sujet avec tous les événements de d (0 : le plus proche de l'agenda). */
export function rangSens(d: Donnees, vec: Float32Array, sim: number) {
  let t = triMemo.get(vec);
  if (!t || t.prep !== d.prep) {
    const v: number[] = [];
    for (const x of d.prep) { const s = similarite(vec, x); if (s != null) v.push(s); }
    // 22/12/2026 : tri natif du tableau typé, puis renversé (100 à 200 ms de moins par profil sur une instance neuve). Mêmes
    // valeurs que le tri décroissant d'avant : l'arrondi en 32 bits garde l'ordre (seuls 0 et -0 peuvent s'échanger, égaux
    // pour la recherche du rang ci-dessous).
    t = { prep: d.prep, tri: Float32Array.from(v).sort().reverse() };
    triMemo.set(vec, t);
  }
  let lo = 0, hi = t.tri.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (t.tri[m] > sim) lo = m + 1; else hi = m; }
  return lo;
}
/** Similarité (cosinus) entre un sujet et un événement, ou null si l'une des deux empreintes manque. */
export function similarite(vec: Float32Array | null | undefined, x: Donnees['prep'][number]): number | null {
  if (!vec || !x.vec) return null;
  // 22/12/2026 : similarités calculées au build pour cette empreinte de sujet (mêmes octets) et cette fiche (même empreinte).
  if (sujetsPre) {
    const a = sensPrecalcule(vec);
    if (a) { const i = sujetsPre.rang.get(x.champs); if (i !== undefined && sujetsPre.vecs[i] === x.vec && !Number.isNaN(a[i])) return a[i]; }
  }
  let m = simMemo.get(vec); if (!m) { m = new WeakMap(); simMemo.set(vec, m); }
  const deja = m.get(x); if (deja !== undefined) return deja;
  const e = x.vec; let s = 0;
  for (let k = 0; k < e.length; k++) s += e[k] * vec[k];
  s /= 127; m.set(x, s);
  return s;
}

// ---------- Classement ----------

export type Format = 'les_deux' | 'sur_place' | 'visio';
type Pont = { mot_source: string; discipline: string; equivalent: string };
export type Donnees = {
  /** vec : empreinte sémantique de l'événement (8 bits par composante), absente tant que la tâche ne l'a pas calculée. */
  prep: { e: Evenement; champs: Champs; vec?: Int8Array | null }[];
  avis: Map<string, string>;
  ponts: Pont[];
  trains: (((lat: number, lon: number) => number | undefined) & { gares?: { lat: number; lon: number }[]; retour?: (lat: number, lon: number) => number | undefined }) | null;
  /** Jugements de pertinence mis en commun (036) : clé du sujet (cleJugement) -> id de l'événement -> verdict et raison. */
  jugements?: Jugements | null;
};
export type Jugement = { v: 'P' | 'V' | 'H'; r: string; re: string };
export type Jugements = Map<string, Map<string, Jugement>>;
/** Disciplines déclarées, sous une forme stable (normalisées, sans doublon, triées) : partie de la clé d'un jugement de sujet. */
export const contexteDisciplines = (disc: string) =>
  [...new Set(String(disc || '').split(/\s*;\s*|\n/).map(x => normaliser(x)).filter(x => x.length > 2))].sort().join(' ; ');
/** Clé d'un jugement (même calcul que collecte/juger.ts). Un domaine se juge seul (« d: ») ; un sujet se juge avec les
 *  disciplines déclarées avec lui (« droit comparé » n'est pas le même sujet pour un publiciste et pour un privatiste). */
export const cleJugement = (s: { mot: string; domaine?: boolean }, contexte = '') =>
  s.domaine ? 'd:' + cleSujet(s.mot) : cleSujet(s.mot) + (contexte ? ' @ ' + contexte : '');
/** Jugement d'une paire (sujet, événement), avec repli (P4-01, 02/12/2026). La clé exacte (sujet et disciplines déclarées)
 *  n'existe pas pour un compte neuf tant que la tâche des jugements n'est pas passée : tout son agenda tombait alors dans
 *  « Sujets voisins ». À défaut, on reprend le jugement du même sujet pris seul, puis sous une autre combinaison de
 *  disciplines (celle qui en partage le plus d'abord). Un domaine (« d: ») n'a pas de contexte : clé exacte seule.
 *  exact : clé exacte seulement (présélection des candidats de collecte/juger.ts, pour que chaque combinaison soit jugée). */
const replisMemo = new WeakMap<Jugements, Map<string, string[]>>();
export function clesDeRepli(j: Jugements, s: { mot: string; domaine?: boolean }, contexte = ''): string[] {
  const exacte = cleJugement(s, contexte);
  if (s.domaine) return [exacte];
  let parBase = replisMemo.get(j);
  if (!parBase) {
    parBase = new Map();
    for (const k of j.keys()) { if (k.startsWith('d:')) continue; const b = k.split(' @ ')[0]; const l = parBase.get(b); if (l) l.push(k); else parBase.set(b, [k]); }
    replisMemo.set(j, parBase);
  }
  const base = cleSujet(s.mot);
  const miens = new Set(contexte ? contexte.split(' ; ') : []);
  const communs = (k: string) => { const c = k.split(' @ ')[1]; return c ? c.split(' ; ').filter(x => miens.has(x)).length : 0; };
  const autres = (parBase.get(base) ?? []).filter(k => k !== exacte && k !== base)
    .sort((a, b) => communs(b) - communs(a) || (j.get(b)?.size ?? 0) - (j.get(a)?.size ?? 0) || a.localeCompare(b));
  return [exacte, ...(exacte !== base && j.has(base) ? [base] : []), ...autres];
}
function versJugements(lignes: Iterable<[string, string, string, string, string]>): Jugements {
  const m: Jugements = new Map();
  for (const [k, id, v, r, re] of lignes) {
    let x = m.get(k); if (!x) { x = new Map(); m.set(k, x); }
    x.set(id, { v: (v === 'P' || v === 'V' ? v : 'H'), r, re });
  }
  return m;
}
/** Jugements sans instantané (repli) : lus dans Neon une fois par relecture des événements. TRI_JUGEMENTS=off les coupe. */
async function jugementsNeon(c: pg.PoolClient): Promise<Jugements | null> {
  if (!(await c.query(`select to_regclass('app.jugements') t`)).rows[0]?.t) return null;
  const r = await c.query(`select sujet, evenement_id, verdict, raison, raison_en from app.jugements`);
  const L: Record<string, string> = { pertinent: 'P', voisin: 'V', hors_sujet: 'H' };
  return versJugements(r.rows.map(x => [x.sujet, x.evenement_id, L[x.verdict] ?? 'H', x.raison, x.raison_en] as [string, string, string, string, string]));
}

// Les événements publics changent une fois par jour (collecte) : textes préparés gardés 2 minutes ; temps de train par
// point de départ gardés 10 minutes. Aucune donnée personnelle dans ces caches.
// source : date de l'instantané embarqué dont viennent les événements, ou null s'ils ont été lus dans Neon.
// brut : copie brute de chaque événement (clé JSON) pour reprendre ses champs au rechargement suivant. Avec l'agenda préparé
// au build (etat-prepare.ts), l'instantané n'est pas décodé : la clé n'est calculée qu'au rechargement suivant, à partir de
// l'événement de l'instantané (vide s'il n'est plus valable : les champs sont alors recalculés).
type Brut = { cle?: string; x: Donnees['prep'][number] };
let brutsInstantane: { genere_le: string; m: Map<string, Evenement> } | null = null;
function cleDe(v: Brut) {
  if (v.cle === undefined) {
    const inst = instantane();
    if (inst && brutsInstantane?.genere_le !== inst.genere_le) brutsInstantane = { genere_le: inst.genere_le, m: new Map(inst.evenements.map(e => [e.id, e])) };
    const src = inst ? brutsInstantane!.m.get(v.x.e.id) : undefined;
    v.cle = src ? JSON.stringify(src) : '';
  }
  return v.cle;
}
// etat : événements repris de l'agenda préparé au build (l'instantané n'a pas été décodé).
type CacheEv = { le: number; jour: string; source: string | null; prep: Donnees['prep']; brut: Map<string, Brut>; jugements: Jugements | null; etat?: boolean };
// 049 (espaces, 08/12/2026) : les événements gardés en mémoire, leur repère de relecture et le rechargement en cours sont
// tenus par espace (src/lib/espace.ts) : une page du Var ne relit ni ne remplace jamais ceux des chercheurs, et inversement.
type EtatEspace = { cacheEv: CacheEv | null; modifDepuis: string | null; rechargement: Promise<unknown> | null;
  cacheIntervenants: { le: number; lignes: { id: string; mots: string[]; fin: string }[]; index?: IndexMots } | null };
const etats = new Map<string, EtatEspace>();
function E(): EtatEspace {
  const e = espaceCourant();
  let x = etats.get(e);
  if (!x) etats.set(e, x = { cacheEv: null, modifDepuis: null, rechargement: null, cacheIntervenants: null });
  return x;
}
const cacheTrains = new Map<string, { le: number; f: Donnees['trains'] }>();

/** Tests à l'aveugle du 01/12/2026 : préparation commune des événements chargés.
 *  - Langue lue dans le titre quand elle contredit nettement la langue enregistrée (badge et règle de la visio lointaine).
 *  - Ville connue sans coordonnées (« Budapest » rangé sous « Lieu à préciser ») : les coordonnées les plus fréquentes
 *    des autres événements de la même ville, pour calculer le trajet. */
function preparer(ev: Evenement[]) {
  const nv = (v: string) => normaliser(String(v || '').replace(/\(.*\)/, ''));
  const coords = new Map<string, Map<string, { lat: number; lon: number; n: number }>>();
  const noms = new Map<string, string>();
  for (const e of ev) {
    if (e.lat == null || e.lon == null || !e.ville) continue;
    const k = nv(e.ville); if (!k) continue;
    if (!noms.has(k)) noms.set(k, String(e.ville).replace(/\(.*\)/, '').trim());
    const m = coords.get(k) ?? new Map(); const kk = `${Number(e.lat).toFixed(1)},${Number(e.lon).toFixed(1)}`;
    const x = m.get(kk) ?? { lat: Number(e.lat), lon: Number(e.lon), n: 0 }; x.n++; m.set(kk, x); coords.set(k, m);
  }
  // Passe 2 (P1) : le séminaire du LARHRA « MSH Lyon Saint-Étienne, 14 avenue Berthelot, Lyon 7e » était placé à
  // Saint-Étienne (55 min) : la ville avait été lue dans le nom de l'institution. Quand l'adresse, noms d'institutions
  // retirés, nomme une autre ville connue de l'agenda (arrondissement ou code postal compris) et plus la ville enregistrée,
  // l'adresse l'emporte.
  const villeDeLieu = (lieu: string) => {
    const seg = sansInstitutions(lieu.replace(/\([^)]*\)/g, ' ')).split(/[,;]/).map(x => normaliser(x.replace(/\b\d{5}\b/g, ' ').replace(/\b\d{1,2}\s*(?:e|er|eme|ème)\b/gi, ' '))).filter(Boolean);
    for (let i = seg.length - 1; i >= 0; i--) if (coords.has(seg[i])) return seg[i];
    return null;
  };
  for (const e of ev) {
    // Passe 3 (P3-17) : langue lue sur le titre et le résumé (un titre court seul se trompait : RO sur un titre hongrois).
    const l = langueEvenement(e);
    if (l && l !== e.langue) e.langue = l;
    if (e.lieu && e.ville && !e.en_ligne) {
      const v = villeDeLieu(e.lieu), k = nv(e.ville);
      if (v && v !== k && !normaliser(sansInstitutions(e.lieu)).includes(k)) {
        const best = [...coords.get(v)!.values()].sort((a, b) => b.n - a.n)[0];
        if (best.n >= 2) { e.ville = noms.get(v) ?? e.ville; e.lat = best.lat; e.lon = best.lon; }
      }
    }
    // Passe 2 (P1) : les séminaires du LARHRA étaient rangés « Conférence » : le filtre « Séminaire » n'en montrait qu'un.
    // Un titre qui commence par « Séminaire » (ou « Seminar ») est un séminaire.
    // P4-20 (passe 4, 02/12/2026) : « [IHRIM] Séminaire spécifique … » (le mot n'est pas en tête) restait « Conférence » et
    // disparaissait du filtre Séminaire ; un appel à contributions était rangé « Conférence ». Le titre l'emporte sur la source.
    if (e.type === 'conference' && /^\s*(?:\[[^\]]*\]\s*)?(?:s[ée]minaire|seminar|seminario)\b/i.test(e.titre)) e.type = 'seminaire';
    if (e.type !== 'appel' && e.type !== 'financement' && e.date_limite
      && /^\s*(?:\[[^\]]*\]\s*)?(?:appel\b|call for|cfp\b|convocatoria|chamada)|appel (?:à|a) (?:contributions?|communications?|articles?|propositions?|textes)|call for (?:papers|proposals|abstracts|contributions)/i.test(e.titre)) e.type = 'appel';
    if (e.type !== 'soutenance' && /^\s*(?:\[[^\]]*\]\s*)?soutenance\b/i.test(e.titre)) e.type = 'soutenance';
    if ((e.lat == null || e.lon == null) && e.ville && !e.en_ligne) {
      const m = coords.get(nv(e.ville));
      const best = m && [...m.values()].sort((a, b) => b.n - a.n)[0];
      if (best && best.n >= 2) { e.lat = best.lat; e.lon = best.lon; }
    }
  }
  return ev;
}

/** Traductions tirées des étiquettes des événements (tests à l'aveugle du 01/12/2026, T3 : « epistemology » à 0 alors que
 *  « épistémologie » en trouvait 16). Les étiquettes sont écrites par paires, le terme français puis son équivalent anglais :
 *  sur tout l'agenda, un terme se traduit par le voisin qu'il a le plus souvent, s'il l'a dans la majorité des cas et
 *  nettement plus souvent que tout autre. Aucun appel à un modèle, et rien de personnel. */
export function traductionsDe(prep: Donnees['prep']) {
  const occ = new Map<string, number>(), paires = new Map<string, Map<string, number>>();
  for (const { e } of prep) {
    const l = (e.etiquettes ?? []).map(normaliser).filter(Boolean);
    for (const x of new Set(l)) occ.set(x, (occ.get(x) ?? 0) + 1);
    for (let i = 0; i + 1 < l.length; i++) {
      const [a, b] = [l[i], l[i + 1]]; if (a === b) continue;
      for (const [x, y] of [[a, b], [b, a]]) { const m = paires.get(x) ?? new Map<string, number>(); m.set(y, (m.get(y) ?? 0) + 1); paires.set(x, m); }
    }
  }
  // À égalité de fréquence, le voisin qui ressemble le plus au terme (racines communes : philosophy, philosophie) l'emporte.
  const tri3s = new Map<string, Set<string>>();
  const tri3 = (w: string) => { let t = tri3s.get(w); if (t) return t; t = new Set<string>(); const x = ` ${w} `; for (let i = 0; i + 3 <= x.length; i++) t.add(x.slice(i, i + 3)); tri3s.set(w, t); return t; };
  const sim = (a: string, b: string) => { const A = tri3(a), B = tri3(b); let n = 0; for (const t of A) if (B.has(t)) n++; return n / (A.size + B.size - n); };
  const res = new Map<string, string>();
  // Lenteur de /agenda (07/12/2026) : la ressemblance était calculée pour les 160 000 paires (0,4 s par instance neuve).
  // Le premier test ne dépend que de la plus haute fréquence, et seuls les voisins des deux plus hautes fréquences peuvent
  // finir premier ou second : la ressemblance n'est calculée que pour eux. Même table (travail/lenteur/traductions.ts).
  for (const [x, m] of paires) {
    const o = occ.get(x) ?? 0;
    let n1 = 0, n2 = 0;
    for (const n of m.values()) { if (n > n1) { n2 = n1; n1 = n; } else if (n < n1 && n > n2) n2 = n; }
    if (n1 < Math.max(1, o * 0.5)) continue;
    const [p1, p2] = [...m.entries()].filter(([, n]) => n >= n2).map(([y, n]) => ({ y, n, s: sim(x, y) })).sort((a, b) => b.n - a.n || b.s - a.s);
    if (!p2 || p1.n >= 2 * p2.n || (p1.n >= p2.n && p1.s >= 0.3 && p1.s >= p2.s + 0.15)) res.set(x, p1.y);
  }
  return res;
}
let traductionsCache: { prep: Donnees['prep']; t: Map<string, string> } | null = null;
const enrichis = new WeakMap<Sujet, Sujet>();
/** Le sujet avec la traduction tirée des étiquettes (si l'agenda en connaît une et qu'elle n'y est pas déjà). Le même objet
 *  revient à chaque appel, pour que la mémoire de correspond() serve. La raison affichée reste le mot de la personne. */
export function avecTraductions(d: Donnees, s: Sujet): Sujet {
  if (!traductionsCache || traductionsCache.prep !== d.prep) traductionsCache = { prep: d.prep, t: traductionsDe(d.prep) };
  const deja = enrichis.get(s); if (deja) return deja;
  const n = normaliser(s.mot);
  const tr = traductionsCache.t.get(n);
  let r = s;
  if (tr && !s.affichage.has(tr) && tr.split(' ').length <= 6) {
    const exp = [...s.affichage.entries()].filter(([k]) => k !== n).map(([, v]) => v);
    r = memoSujet(JSON.stringify(['traduit', s.mot, exp, tr, s.proches.map(x => x.brut), !!s.domaine]), () => ({ ...construireSujet(s.mot, [...exp, tr], s.proches.map(x => x.brut)), ...(s.domaine ? { domaine: true } : {}) }));
  }
  // Tests à l'aveugle, passe 2 (P1, 01/12/2026) : le colloque « 140 ans de syndicalisme à Lyon et Paris » manquait à une
  // historienne du « mouvement ouvrier ». Le terme proche « trade unionism » était connu, mais sa traduction d'un seul mot,
  // « syndicalisme », ne l'était pas (un proche d'un seul mot ramène trop de bruit). Les termes proches se traduisent aussi par
  // les paires d'étiquettes ; un tel mot ne vaut que dans le titre, et seulement si l'événement est déjà rattaché aux sujets
  // de la personne par ses étiquettes (voir classer).
  if (!s.domaine && s.proches.length) {
    const pris = new Set([...r.affichage.keys(), ...r.proches.map(x => x.n)]);
    const tr2: { n: string; brut: string }[] = [];
    for (const x of s.proches) {
      const y = traductionsCache.t.get(x.n);
      if (!y || pris.has(y) || y.length < 5 || y.split(' ').length > 4) continue;
      const ps = porteursDe(y);
      if (!ps.length || ps.every(m => GENERIQUES.has(m) || TROP_LARGES.has(m))) continue;
      pris.add(y); tr2.push({ n: y, brut: y });
    }
    if (tr2.length) {
      const base = r;
      r = memoSujet(JSON.stringify(['proches-traduits', s.mot, [...base.affichage.keys()], tr2.map(x => x.n)]), () => ({ ...base, prochesTraduits: tr2 }));
    }
  }
  enrichis.set(s, r);
  return r;
}
/** Traductions tirées des étiquettes (traductionsDe), pour la recherche libre (src/lib/recherche.ts, P7-06 du 02/12/2026). */
export function traductionsConnues(d: Donnees): Map<string, string> {
  if (!traductionsCache || traductionsCache.prep !== d.prep) traductionsCache = { prep: d.prep, t: traductionsDe(d.prep) };
  return traductionsCache.t;
}
/** Terme proche traduit (voir avecTraductions) trouvé dans le titre, en expression entière. */
function procheTraduitDansTitre(s: Sujet, ch: Champs) {
  for (const p of s.prochesTraduits ?? []) if (expressionDans(ch.titre, p.n)) return p.brut;
  return null;
}

/** Rubriques de site : un mot-clé posé sur la moitié au moins des annonces d'un même site (4 au moins). Mesuré le 01/12/2026 :
 *  171 cas, dont « histoire du droit » sur l'institut d'histoire du droit de Francfort et « neurosciences » à McGill. */
function marquerRubriques(prep: Donnees['prep']) {
  const site = (l: string) => { try { return new URL(l).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const par = new Map<string, { n: number; t: Map<string, number> }>();
  for (const { e, champs } of prep) {
    const h = site(e.lien); if (!h) continue;
    const m = par.get(h) ?? { n: 0, t: new Map<string, number>() }; m.n++;
    for (const th of new Set(champs.themes)) m.t.set(th, (m.t.get(th) ?? 0) + 1);
    par.set(h, m);
  }
  for (const { e, champs } of prep) {
    const m = par.get(site(e.lien)); if (!m || m.n < 4) continue;
    const r = champs.themes.filter(th => (m.t.get(th) ?? 0) >= Math.max(4, m.n * 0.5));
    if (r.length) champs.rubriques = new Set(r);
  }
  return prep;
}

/** Relit les événements à venir et prépare leurs champs. Un événement inchangé garde ses champs préparés d'un rechargement
 *  à l'autre, et avec eux la mémoire des correspondances (tests à l'aveugle T8 et T9 : sinon chaque rechargement, toutes les
 *  2 minutes, recomparait tout, 2 à 4 s). */
// modifDepuis (dans E()) : dernière date de modification lue (horloge de la base).
let colonneModif: { le: number; ok: boolean } | null = null;
async function colonneModifiee(c: pg.PoolClient) {
  if (!colonneModif || Date.now() - colonneModif.le > 600_000) colonneModif = { le: Date.now(), ok: (await c.query(
    `select 1 from information_schema.columns where table_schema = 'app' and table_name = 'evenements' and column_name = 'modifie_le'`)).rowCount === 1 };
  return colonneModif.ok;
}
/** Liste brute à jour : relecture complète au premier passage et chaque jour, sinon seuls les événements modifiés depuis
 *  la dernière lecture (0033). Les événements inchangés sont repris de leur copie brute gardée en cache (clé JSON). */
/** F7 et F11 (passe C3, 24/12/2026) : chez les chercheurs, la vie interne, l'orientation et les cérémonies (horsRecherche,
 *  src/lib/hors-recherche.ts) sont retirées au chargement, comme une fiche masquée : liste, recherche, compteurs et mail. */
async function evenementsAJour(c: pg.PoolClient, inst: Instantane | null, jour = aujourdhui()): Promise<Evenement[]> {
  const l = await evenementsAJourBruts(c, inst, jour);
  return espaceCourant() === 'chercheurs' ? l.filter(e => !horsRecherche(e)) : l;
}
async function evenementsAJourBruts(c: pg.PoolClient, inst: Instantane | null, jour = aujourdhui()): Promise<Evenement[]> {
  const s_ = E();
  // Instantané embarqué (01/12/2026) : les événements à venir viennent du disque de la fonction, bornés au jour présent ;
  // des copies, parce que preparer() les modifie. Neon ne sert que si l'instantané manque, est invalide ou périmé.
  if (inst) { s_.modifDepuis = null; return inst.evenements.filter(e => aVenir(e, jour)).map(e => structuredClone(e)); }
  const complet = !s_.cacheEv || s_.cacheEv.jour !== aujourdhui() || !s_.modifDepuis || !(await colonneModifiee(c));
  if (complet) {
    const debut = (await c.query(`select to_char(now() - interval '1 minute', 'YYYY-MM-DD"T"HH24:MI:SS.USOF') t`)).rows[0].t as string;
    const tout = await chargerEvenements(c);
    if (await colonneModifiee(c)) s_.modifDepuis = debut;
    return tout;
  }
  const modifies = await chargerEvenements(c, aujourdhui(), s_.modifDepuis);
  if (!modifies.length) return [...s_.cacheEv!.brut.values()].map(v => JSON.parse(cleDe(v)) as Evenement);
  const parId = new Map([...s_.cacheEv!.brut.entries()].map(([id, v]) => [id, JSON.parse(cleDe(v)) as Evenement]));
  for (const m of modifies) {
    const { retenu, modifie_le, ...e } = m;
    if (retenu) parId.set(e.id, e as Evenement); else parId.delete(e.id);
  }
  // Une minute de recouvrement : une écriture en cours pendant la lecture est relue la fois suivante.
  const dernier = modifies[modifies.length - 1].modifie_le;
  s_.modifDepuis = (await c.query(`select to_char($1::timestamptz - interval '1 minute', 'YYYY-MM-DD"T"HH24:MI:SS.USOF') t`, [dernier])).rows[0].t;
  return [...parId.values()].sort((a, b) => (a.date_debut ?? '').localeCompare(b.date_debut ?? '') || (a.heure_debut ?? '').localeCompare(b.heure_debut ?? ''));
}
async function rechargerEvenements(c: pg.PoolClient, jour = aujourdhui(), avecEtat = true) {
  const s_ = E();
  // Agenda préparé au build (14/12/2026, etat-prepare.ts) : chez les chercheurs, si l'état a été préparé par ce code, pour
  // l'instantané embarqué et pour ce jour. Sinon, préparation à la volée ci-dessous, comme avant.
  if (avecEtat && espaceCourant() === 'chercheurs') {
    await attendreEtat(jour);
    marquer('etat_lu');
    const et = etatPrepare(jour, champsDe);
    marquer('etat');
    if (et) { await reprendreEtat(c, et, jour); marquer('etat_pris'); return; }
  }
  prefiltre = null; sujetsPre = null;
  const inst = instantane();
  const brut = await evenementsAJour(c, inst, jour);
  const avant = s_.cacheEv?.brut ?? new Map<string, Brut>();
  const apres = new Map<string, Brut>();
  const cles = brut.map(e => JSON.stringify(e));
  preparer(brut);   // langue et coordonnées : calculées sur tout l'agenda
  // Avec l'instantané, les événements en sont tous tirés : leurs champs rangés servent (preDe), sinon champsDe.
  const pre = inst ? preDe(inst) : null;
  const prep = brut.map((e, i) => {
    const v = avant.get(e.id);
    const x = v && cleDe(v) === cles[i] ? v.x : { e, champs: pre?.champs(e) ?? champsDe(e) };
    apres.set(e.id, { cle: cles[i], x });
    return x;
  });
  if (espaceCourant() === 'chercheurs') await chargerEmpreintesEvenements(c, prep, inst);
  let jugements: Jugements | null = null;
  if (process.env.TRI_JUGEMENTS !== 'off' && espaceCourant() === 'chercheurs') {
    try { jugements = inst ? (inst.jugements ? versJugements(inst.jugements) : null) : await jugementsNeon(c); }
    catch (e) { console.error('jugements de pertinence :', (e as Error).message); }
  }
  s_.cacheEv = { le: Date.now(), jour, source: inst?.genere_le ?? null, prep: marquerRubriques(prep), brut: apres, jugements };
  // Même liste, même ordre que l'instantané (aucun événement passé depuis) : même table des traductions.
  if (pre && inst && brut.length === inst.evenements.length) traductionsCache = { prep: s_.cacheEv.prep, t: pre.traductions() };
  etatInstance.agendaPret = true;
}
/** Reprend l'agenda préparé au build : mêmes objets que ceux que rechargerEvenements aurait construits (événements préparés,
 *  champs et rubriques, jugements, traductions, index de la recherche), empreintes sémantiques reprises de l'instantané. */
async function reprendreEtat(c: pg.PoolClient, et: EtatPrepare, jour: string) {
  const s_ = E();
  s_.modifDepuis = null;
  const prep = et.prep as Donnees['prep'];
  const brut = new Map<string, Brut>();
  for (const x of prep) brut.set(x.e.id, { x });
  // Empreintes : les mêmes que celles de l'instantané, rangées dans l'état.
  await chargerEmpreintesEvenements(c, prep, { genere_le: et.genere_le, modele: et.modele, vecteurs: et.vecteurs, vecteurs_depuis: et.vecteurs_depuis } as Instantane);
  const jugements = process.env.TRI_JUGEMENTS !== 'off' ? et.jugements : null;
  s_.cacheEv = { le: Date.now(), jour, source: et.genere_le, prep, brut, jugements, etat: true };
  traductionsCache = { prep, t: et.traductions };
  if (et.index) indexFournis.set(prep, et.index);
  // 14/12/2026 : fréquences des racines (motsRares) et préfiltre des noms (personneDans), calculés au build.
  freqCache = et.frequences ? { prep, f: et.frequences } : null;
  poserPrefiltreNoms(prep.map(x => x.e), et.noms as PrefiltreNoms | undefined);
  if (Array.isArray(et.sous_champs) && et.sous_champs.length === prep.length) amorcerSousChamps(prep.map(x => x.e), et.sous_champs);
  // 21/12/2026 : textes des structures (labo.ts), normalisés au build.
  if (Array.isArray(et.textes_labo) && et.textes_labo.length === prep.length) amorcerTextesLabo(prep.map(x => x.e), et.textes_labo);
  // 22/12/2026 (D5) : correspondances et similarités des sujets des inscrits, calculées au build (après les empreintes).
  amorcerSujets(prep, et.sujets);
  etatInstance.agendaPret = true;
}
/** Préparation à la naissance de l'instance (21/12/2026, lenteur du premier /agenda ; src/lib/demarrage.ts) : l'agenda préparé
 *  au build est relu et repris dès le chargement du code, sans attendre le premier visiteur et sans jamais toucher la base
 *  (un client qui refuse toute requête : si la reprise en demandait une, rien n'est gardé et la page la refera comme avant).
 *  Une page arrivée pendant ce temps attend cette préparation au lieu d'en lancer une seconde (chargerDonnees). */
let demarrage: Promise<void> | null = null;
/** Les événements préparés de cette instance (sans données personnelles), ou null. */
export const donneesPreparees = (): Donnees | null => { const c = E().cacheEv; return c ? { prep: c.prep, jugements: c.jugements } as Donnees : null; };
export function preparerAuDemarrage(): Promise<void> {
  if (demarrage) return demarrage;
  const sansBase = { query: async () => { throw new Error('aucune lecture de la base au démarrage'); } } as unknown as pg.PoolClient;
  demarrage = (async () => {
    const s_ = E();
    if (s_.cacheEv || espaceCourant() !== 'chercheurs') return;
    const jour = aujourdhui();
    await attendreEtat(jour);
    if (s_.cacheEv) return;
    const et = etatPrepare(jour, champsDe);
    if (!et) return;
    try { await reprendreEtat(sansBase, et, jour); }
    catch (e) { s_.cacheEv = null; etatInstance.agendaPret = false; console.warn('[demarrage] reprise de l\'état laissée à la première page :', (e as Error).message); }
  })().finally(() => { demarrage = null; });
  return demarrage;
}
/** Pour collecte/etat-prepare.ts (build) : prépare l'agenda d'un jour exactement comme une instance neuve, à partir de
 *  l'instantané, sans base (c ne doit pas servir) et sans reprendre un état déjà préparé. */
export async function _preparerPourEtat(c: pg.PoolClient, jour: string) {
  // Comme une instance neuve : rien de repris d'une préparation précédente (un autre jour).
  const s_ = E();
  s_.cacheEv = null; s_.modifDepuis = null; traductionsCache = null;
  await rechargerEvenements(c, jour, false);
  const d = { prep: s_.cacheEv!.prep, jugements: s_.cacheEv!.jugements } as Donnees;
  return { prep: s_.cacheEv!.prep, jugements: s_.cacheEv!.jugements, traductions: traductionsConnues(d) };
}
export async function chargerDonnees(c: pg.PoolClient, p: Profil): Promise<Donnees> {
  const s_ = E();
  const maintenant = Date.now();
  // 21/12/2026 (lenteur, premier /agenda d'une instance : 0,2 s mesurées en production) : la table des trains d'une commune
  // pas encore vue part tout de suite sur une seconde connexion, pendant la relecture de l'état préparé (calcul pur), au lieu
  // d'attendre après elle. Même requête, même résultat ; en cas d'échec, elle est refaite comme avant sur la connexion de la page.
  const depart = p.depart_lat != null && p.depart_lon != null ? { lat: p.depart_lat, lon: p.depart_lon } : null;
  // D2 : la table sans TGV a sa propre entrée (lue seulement pour un profil qui a coché la case).
  const cleTrain = depart ? `${Math.round(depart.lat * 100) / 100},${Math.round(depart.lon * 100) / 100}${p.sans_tgv ? ',s' : ''}` : '';
  const dejaTrain = depart ? cacheTrains.get(cleTrain) : undefined;
  const pTrains = depart && p.transport !== 'voiture' && !(dejaTrain && maintenant - dejaTrain.le < 24 * 3600_000)
    ? import('./db').then(({ commeUtilisateur }) => commeUtilisateur(null, c2 => tempsTrainDepuis(c2, depart, !!p.sans_tgv))).then(f => ({ f }), () => null)
    : null;
  if (demarrage) await demarrage.catch(() => {});
  if (!s_.cacheEv || s_.cacheEv.jour !== aujourdhui()) await rechargerEvenements(c);
  else if (maintenant - s_.cacheEv.le > 600_000 && s_.cacheEv.source
    && (s_.cacheEv.etat ? instantaneEncoreValable(s_.cacheEv.source) : instantane()?.genere_le === s_.cacheEv.source)) {
    // Instantané toujours valable : rien à relire (il ne change qu'avec un nouveau déploiement).
    s_.cacheEv.le = maintenant;
  } else if (maintenant - s_.cacheEv.le > 600_000 && !s_.rechargement) {
    // Mesuré le 01/12/2026 : le rechargement des 8 300 événements bloquait une page sur quelques-unes 2 à 3 s. Les données
    // gardées servent tout de suite, la relecture se fait à côté, sur sa propre connexion.
    s_.cacheEv.le = maintenant;
    s_.rechargement = import('./db').then(({ commeUtilisateur }) => commeUtilisateur(null, c2 => rechargerEvenements(c2)))
      .catch(e => console.error('rechargement des événements :', (e as Error).message)).finally(() => { s_.rechargement = null; });
  }
  marquer('evts');
  const avis = new Map((await c.query('select evenement_id, valeur from avis where user_id = $1', [p.user_id])).rows.map(r => [r.evenement_id as string, r.valeur as string]));
  const ponts = (await c.query(`select p.mot_source, p.discipline, p.equivalent from ponts_gardes g join ponts p on p.id = g.pont_id where g.user_id = $1 and g.garde`, [p.user_id])).rows as Pont[];
  let trains: Donnees['trains'] = null;
  if (depart && p.transport !== 'voiture') {
    // Passe 3 (P3-04) : clé arrondie au centième de degré (1 km environ), comme les compteurs de l'accueil (/api/compter),
    // pour qu'une même commune ne relise jamais la table deux fois ; gardée 24 h (la table change une fois par mois).
    const cle = cleTrain;
    const x = cacheTrains.get(cle);
    if (x && maintenant - x.le < 24 * 3600_000) trains = x.f;
    else {
      marquer('trains0');
      const t = pTrains ? await pTrains : null;
      trains = t ? t.f : await tempsTrainDepuis(c, depart, !!p.sans_tgv);
      marquer('trains');
      if (cacheTrains.size > 200) cacheTrains.clear();
      cacheTrains.set(cle, { le: maintenant, f: trains });
    }
  }
  return { prep: s_.cacheEv.prep, avis, ponts, trains, jugements: s_.cacheEv.jugements };
}

/** classementDe (E9, passe C2) : profil contre lequel juger si le classement par Opus est à jour, quand seul le trajet diffère
 *  du profil enregistré (compteur en direct des réglages du trajet). */
export type Options = { avecEcartes?: boolean; format?: Format; gratuit?: boolean; relache?: boolean; jugementsExacts?: boolean; classementDe?: Profil };
/** Temps de trajet d'un événement depuis le point de départ (vrais horaires SNCF quand ils existent, sinon une estimation et sa fourchette). */
// Tests à l'aveugle T8 et T9 (01/12/2026) : hors du réseau SNCF, l'estimation à vol d'oiseau mettait Oxford à 6 h 15 de
// Paris (4 h en vrai, par l'Eurostar) et Hambourg à 10 h 15 (8 h). Grandes gares étrangères reliées à Paris par un train
// direct, avec le meilleur temps depuis Paris (horaires 2026, Eurostar, TGV, ICE, Lyria, Frecciarossa) : une destination à
// moins de 150 km de l'une d'elles s'atteint par Paris (traversée de Paris comprise, puis un train régional).
const GARES_ETRANGERES: [string, number, number, number][] = [
  ['Londres', 51.531, -0.126, 140], ['Bruxelles', 50.836, 4.336, 85], ['Rotterdam', 51.925, 4.469, 160], ['Amsterdam', 52.379, 4.9, 200],
  ['Luxembourg', 49.6, 6.134, 125], ['Cologne', 50.943, 6.959, 200], ['Francfort', 50.107, 8.663, 235], ['Stuttgart', 48.784, 9.182, 190],
  ['Munich', 48.14, 11.558, 340], ['Berlin', 52.525, 13.369, 480], ['Hambourg', 53.553, 10.007, 480], ['Bâle', 47.547, 7.59, 185],
  ['Zurich', 47.378, 8.54, 245], ['Turin', 45.062, 7.678, 335], ['Milan', 45.486, 9.204, 430], ['Barcelone', 41.379, 2.14, 400], ['Madrid', 40.406, -3.689, 600],
];
const PARIS = { lat: 48.8566, lon: 2.3522 };
// Au-delà des mers : en avion. Une durée en train pour Princeton (27 h 30) n'avait pas de sens.
const ILES = new Set(['IE', 'IS', 'CY', 'MT']);
/** Trajet en avion : 3 h d'aéroports et d'accès, puis 750 km/h. */
export const tempsAvion = (km: number) => Math.round((180 + km / 750 * 60) / 15) * 15;
/** Passe 3 (P3-05, 01/12/2026) : en voiture, Paris s'affichait à 10 h de Clermont, Oslo à 46 h 45, Oxford à 23 h 15. La
 *  voiture prenait le haut d'une fourchette de 1,8 fois l'estimation, sans plafond ni avion. Désormais : distance routière
 *  (vol d'oiseau plus 30 % de détour en dessous de 300 km, 20 % au-delà) à une vitesse moyenne qui croît avec la distance
 *  (55 km/h en ville et autour, 75 sur route, 85 sur les trajets régionaux, 95 sur autoroute), plus 10 min de départ et d'arrivée ; estimation marquée
 *  « ≈ », sans fourchette. */
export function tempsVoiture(km: number) {
  const route = km * (km < 300 ? 1.3 : 1.2);
  const v = km < 30 ? 55 : km < 100 ? 75 : km < 250 ? 85 : 95;
  return Math.round((10 + route / v * 60) / 5) * 5;
}
/** Au-delà de cette distance (vol d'oiseau), l'avion est proposé dès qu'il est plus court, quel que soit le mode choisi. */
export const SEUIL_AVION_KM = 700;
/** Plafond de vraisemblance : aucun trajet terrestre affiché au-delà de deux fois le vol d'oiseau à 80 km/h, plus 1 h. */
const plafond = (km: number) => 60 + 2 * km / 80 * 60;

/** Passe 3 (P3-05) : une seule logique pour les trois modes, la liste, la carte, la recherche et le mail :
 *  1. temps terrestre selon le mode : train (vrais horaires SNCF, sinon estimation), voiture (estimation routière), ou
 *     le plus court des deux pour « train et voiture » ;
 *  2. au-delà des mers, ou au-delà de 700 km quand le vol est plus court, l'avion ;
 *  3. un temps terrestre invraisemblable (plafond ci-dessus) est remplacé par l'avion au-delà de 300 km, sinon borné.
 *  Rejoué sur une table de cas (6 départs, 6 arrivées, 3 modes) : travail/test_trajets_p3.ts. */
export function trajetDe(d: Donnees, p: Profil, e: Evenement, depart: { lat: number; lon: number } | null) {
  if (e.en_ligne || !depart || e.lat == null || e.lon == null) return { minutes: null as number | null, minutesMax: null as number | null, avion: false };
  return trajetEntre(d.trains, p.transport, depart, { lat: e.lat, lon: e.lon, pays: e.pays });
}
/** G4 (passe C4, 25/12/2026, Z5-08) : un événement sur place hors d'Europe dont on n'a pas les coordonnées (« Massachusetts »)
 *  était rangé « sans lieu », au milieu de la liste, comme s'il pouvait être à côté (le séminaire de Marbourg, faute de
 *  géocodage, était même en tête, choisi par Opus). Hors d'Europe, il est forcément au-delà du trajet : il va avec les
 *  lointains. Un appel garde sa place (on y répond à distance). En Europe, le lieu reste « à préciser ». */
export const horsEuropeSansLieu = (e: Evenement) => !e.en_ligne && e.lat == null && !!e.pays && e.pays !== '??' && cercle(e.pays) === 'monde'
  && !((e.type === 'appel' || e.type === 'financement') && !!e.date_limite);
/** P8-18 : temps de train vers chaque gare, gardé pour une même table (une ville sans gare cherche autour d'elle). */
const memoGares = new WeakMap<object, Map<object, number | undefined>>();
export function trajetEntre(trains: Donnees['trains'], transport: Profil['transport'], depart: { lat: number; lon: number }, arrivee: { lat: number; lon: number; pays?: string | null }) {
  const km = distanceKm(depart, arrivee);
  const pays = arrivee.pays ?? '';
  const avionMin = tempsAvion(km);
  const outreMer = ILES.has(pays) || (cercle(pays) === 'monde' && km > 900);
  if (outreMer) return { minutes: avionMin as number | null, minutesMax: avionMin as number | null, avion: true };
  // Train : [temps, haut de l'estimation ou null si horaires réels].
  const parTrain = (): [number, number | null] => {
    const reel = trains ? trains(arrivee.lat, arrivee.lon) : undefined;
    if (reel != null) return [reel, null];
    if (pays === 'FR' || ((!pays || pays === '??') && arrivee.lat > 41.3 && arrivee.lat < 51.1 && arrivee.lon > -5.2 && arrivee.lon < 9.6)) {
      // Ville française sans gare dans la table (Apt, Melle) : estimation, haut borné à 1,35 fois.
      const m = tempsEstime(km, 'train');
      // P8-18 (passe 8, 03/12/2026) : Melle « ≈ 3 h » de Saint-Étienne (5 à 6 h en vrai), ce qui la faisait entrer dans le
      // trajet. Le train jusqu'à la gare desservie la plus proche (à 80 km au plus), plus la fin du trajet en car ou en
      // voiture (15 min et 1,5 min par km), fait foi quand il est plus long que l'estimation à vol d'oiseau.
      let parGare: number | undefined;
      const memo = trains ? (memoGares.get(trains) ?? memoGares.set(trains, new Map()).get(trains)!) : null;
      for (const g of trains?.gares ?? []) {
        if (Math.abs(g.lat - arrivee.lat) > 0.75) continue;   // 80 km de latitude au plus : on évite le calcul complet
        const k = distanceKm(g, arrivee);
        if (k > 80) continue;
        let t = memo!.get(g);
        if (t === undefined && !memo!.has(g)) { t = trains!(g.lat, g.lon); memo!.set(g, t); }
        if (t != null) { const v = t + 15 + k * 1.5; if (parGare == null || v < parGare) parGare = v; }
      }
      if (parGare != null && parGare > m) { const v = Math.round(parGare / 15) * 15; return [v, Math.round(v * 1.15 / 15) * 15]; }
      return [m, km < 150 ? m : Math.round(m * 1.35 / 15) * 15];
    }
    // Étranger hors réseau SNCF (tests T6, T7 : Zurich à 2 h 15 de Saint-Étienne, Munich à 3 h 20 ; 5 h 45 et 8 h en vrai) :
    // 1 h, puis 85 km à vol d'oiseau par heure, ou par Paris et une grande gare étrangère si c'est plus court.
    let m = 60 + km * 0.7;
    const versParis = distanceKm(depart, PARIS) < 20 ? 5 : trains ? trains(PARIS.lat, PARIS.lon) : undefined;
    if (versParis != null) for (const [, lat, lon, depuisParis] of GARES_ETRANGERES) {
      const k = distanceKm({ lat, lon }, arrivee);
      if (k > 150) continue;
      const v = versParis + (versParis > 5 ? 60 : 0) + depuisParis + (k > 5 ? 30 + k * 0.75 : 0) + 10;
      if (v < m) m = v;
    }
    m = Math.round(m / 15) * 15;
    return [m, m];
  };
  const voiture = tempsVoiture(km);
  let minutes: number, minutesMax: number | null;
  if (transport === 'voiture') { minutes = voiture; minutesMax = voiture; }
  else {
    const [t, tMax] = parTrain();
    if (transport === 'les_deux' && voiture < (tMax ?? t)) { minutes = voiture; minutesMax = voiture; }
    else { minutes = t; minutesMax = tMax; }
  }
  const haut = minutesMax ?? minutes;
  // P8-18 (passe 8, 03/12/2026) : Aix « ≈ 4 h en avion » depuis Rennes, alors qu'un TGV direct existe : en France, avec un
  // vrai temps de train, l'avion ne l'emporte que s'il fait gagner plus d'un tiers du temps.
  if (pays === 'FR' && transport !== 'voiture' && minutesMax == null && minutes <= avionMin * 1.5) return { minutes, minutesMax, avion: false };
  // Passe 2 (P3) puis passe 3 : au-delà de 700 km, l'avion quand il est plus court (Oslo, Lisbonne, Naples), en train
  // comme en voiture ; et jamais un temps terrestre invraisemblable.
  if ((km > SEUIL_AVION_KM && avionMin < haut) || (km > 300 && haut > plafond(km) && avionMin < haut)) return { minutes: avionMin, minutesMax: avionMin, avion: true };
  if (haut > plafond(km)) { const b = Math.round(plafond(km) / 15) * 15; return { minutes: Math.min(minutes, b), minutesMax: b, avion: false }; }
  return { minutes, minutesMax, avion: false };
}

/** Format : en visio, seuls les événements qu'on peut suivre à distance ; sur place, pas ceux uniquement en ligne. */
const horsFormat = (e: Evenement, format: Format) => (format === 'visio' && !(e.en_ligne || e.visio === true)) || (format === 'sur_place' && e.en_ligne);

// pays (14/12/2026) : filtre « En France » ou « À l'étranger » de l'agenda (cotePays, src/lib/lieux.ts), que la recherche respecte.
export type OptionsRecherche = { format?: Format; gratuit?: boolean; type?: string; avecEcartes?: boolean; pays?: 'france' | 'etranger' };
/** Recherche libre (demandée par 6 personas sur 8, 29/11/2026) : dans TOUS les événements à venir, pas seulement ceux du tri.
 *  Chaque mot tapé doit commencer un mot du titre, des intervenants, du lieu, de la ville, du résumé ou des mots-clés.
 *  R33 (30/11/2026) : les filtres affichés comme actifs (format, « Sans les payants », type) et les événements écartés
 *  s'appliquent aussi à la recherche, avec les mêmes règles que classer ; les sujets et le trajet, eux, ne filtrent pas. */
type TextesRecherche = { fond: string[]; autour: string[]; titre: string[]; titreN: string; fondN: string; brut: Set<string> };
const textesMemo = new WeakMap<object, TextesRecherche>();
/** Mots en minuscules avec leurs accents (« über » reste « über ») : pour les mots courts, où l'accent fait le sens. */
const motsBruts = (x: string) => x.normalize('NFC').toLocaleLowerCase('fr').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
function textesRecherche(e: Evenement, ch: Champs) {
  let t = textesMemo.get(ch);
  if (!t) {
    const mots = (x: string) => [...new Set(normaliser(x).split(' ').filter(Boolean))];
    const fondTexte = `${e.titre} ${e.resume} ${e.themes.join(' ')}`;
    t = { fond: mots(fondTexte), autour: mots(`${e.intervenants} ${e.lieu} ${e.ville}`), titre: mots(e.titre),
      titreN: ' ' + normaliser(e.titre) + ' ', fondN: ' ' + normaliser(fondTexte) + ' ',
      brut: new Set(motsBruts(`${fondTexte} ${e.intervenants} ${e.lieu} ${e.ville}`)) };
    textesMemo.set(ch, t);
  }
  return t;
}
/** Passe 3 (P3-10) : un mot tapé de 4 lettres au plus ne trouve qu'un mot entier (ou son pluriel), avec ses accents :
 *  « Uber » ne trouve plus « über » (38 conférences allemandes), « rat » ne trouve plus « Rates », « Keck » ne trouve plus
 *  « Keckley ». Au-delà, comme avant : début de mot sans accents, s'il n'y manque que quelques lettres, puis tout mot
 *  qui commence ainsi à partir de 6 lettres. Renvoie 2 pour un mot entier, 1 pour un début de mot, 0 sinon. */
function niveauMot(liste: string[], m: string, brutTape: string, brut: Set<string>): number {
  if (m.length <= 4) return [brutTape, brutTape + 's', brutTape + 'x'].some(f => brut.has(f)) && liste.length > 0 && hasNorm(liste, m) ? 2 : 0;
  if (liste.includes(m)) return 2;
  return liste.some(w => w.startsWith(m) && (m.length >= 6 || w.length - m.length <= 3)) ? 1 : 0;
}
const hasNorm = (liste: string[], m: string) => liste.some(w => w === m || w === m + 's' || w === m + 'x');
/** P7-06 (02/12/2026) : la page Agenda cherche désormais avec src/lib/recherche.ts (mots entiers, racines, traductions).
 *  Cette version (début de mot, sans racines) reste telle quelle pour la présélection du classement par Opus
 *  (preselectionner, classement.ts), dont le résultat ne doit pas changer. */
export function rechercherPreselection(d: Donnees, p: Profil, q: string, opts: OptionsRecherche = {}, max = 80): Trie[] {
  const mots = normaliser(q).split(' ').filter(m => m.length > 1);
  if (!mots.length) return [];
  // Les mêmes mots, avec leurs accents, pour les mots courts.
  const brutsTapes = motsBruts(q).filter(m => normaliser(m).length > 1);
  const brutDe = (m: string) => brutsTapes.find(b => normaliser(b) === m) ?? m;
  // P4-19 (passe 4) : l'expression se prend telle que tapée, petits mots compris (« Conseil d'État » ne s'écrit pas
  // « conseil etat », « Rennes 2 » pas « rennes »).
  const qn = normaliser(q);
  const expression = qn.includes(' ') ? ' ' + qn + ' ' : '';
  const format: Format = opts.format ?? ((p as any).format as Format) ?? 'les_deux';
  const depart = p.depart_lat != null && p.depart_lon != null ? { lat: p.depart_lat, lon: p.depart_lon } : null;
  const ajd = aujourdhui();
  const res: (Trie & { pertinence: number; niveau: number })[] = [];
  const vus = new Set<string>();
  for (const { e, champs } of d.prep) {
    if (opts.type && e.type !== opts.type) continue;
    if (opts.pays && cotePays(e) !== opts.pays) continue;
    if (horsFormat(e, format)) continue;
    if (opts.gratuit && e.gratuit === false) continue;
    if (d.avis.get(e.id) === 'pas_pour_moi' && !opts.avecEcartes) continue;
    const t = textesRecherche(e, champs);
    // Chaque mot doit être trouvé quelque part (titre, résumé, mots-clés, puis intervenants, lieu, ville).
    let pertinence = 0, ok = true;
    for (const m of mots) {
      const b = brutDe(m);
      const enTitre = niveauMot(t.titre, m, b, t.brut), auFond = enTitre || niveauMot(t.fond, m, b, t.brut), autour = auFond ? 0 : niveauMot(t.autour, m, b, t.brut);
      if (!enTitre && !auFond && !autour) { ok = false; break; }
      // Titre avant résumé, mots entiers avant débuts de mots, intervenants et lieux en dernier.
      pertinence += enTitre ? 10 + enTitre * 3 : auFond ? 4 + auFond * 2 : 1 + autour;
    }
    if (!ok) continue;
    // L'expression exacte (« front populaire ») vaut bien plus que ses mots épars.
    if (expression) { if (t.titreN.includes(expression)) pertinence += 40; else if (t.fondN.includes(expression)) pertinence += 15; }
    // P4-19 : niveaux, puis la date dans chaque niveau (« juin 2027 avant décembre » à cause de quelques points d'écart).
    const niveau = expression ? (t.titreN.includes(expression) ? 3 : t.fondN.includes(expression) ? 2 : mots.every(m => niveauMot(t.titre, m, brutDe(m), t.brut)) ? 1 : 0)
      : (niveauMot(t.titre, mots[0], brutDe(mots[0]), t.brut) ? 1 : 0);
    // Doublons entre sources : même titre et même jour, une seule fois.
    const cle = normaliser(e.titre) + '|' + e.date_debut;
    if (vus.has(cle)) continue;
    vus.add(cle);
    const { minutes, minutesMax, avion } = trajetDe(d, p, e, depart);
    const prochaine = e.seances.find(s => s >= ajd) ?? e.date_debut;
    res.push({ ...e, score: 0, pertinence, niveau, raisons: [], minutes, minutesMax, ...(avion ? { avion } : {}), zone: 'proche', exceptionnel: false, cercle: cercle(e.pays), avis: d.avis.get(e.id) ?? null, prochaine });
  }
  // P4-19 : quand l'expression exacte est trouvée dans au moins 3 événements, les mots épars sont du bruit (« Rennes 2 »
  // renvoyait 60 résultats où « Rennes » et « 2 » étaient séparés). Puis niveau, date, et pertinence à date égale.
  const avecExpr = expression ? res.filter(r => r.niveau >= 2) : [];
  const garde = avecExpr.length >= 3 ? avecExpr : res;
  return garde.sort((a, b) => b.niveau - a.niveau || a.prochaine.localeCompare(b.prochaine) || b.pertinence - a.pertinence).slice(0, max).map(({ pertinence, niveau, ...x }) => x as Trie);
}
/** Événements enregistrés (signet), tous à venir, quels que soient le trajet, les filtres et les réglages (tests à
 *  l'aveugle du 01/12/2026 : « il y a Écartés dans la colonne mais pas Enregistrés »). Un événement déjà classé garde
 *  ses raisons et son trajet ; un autre (sorti des sujets depuis, ou masqué par un réglage) est repris tel quel. */
export function enregistres(d: Donnees, p: Profil, classes: Trie[]): Trie[] {
  return selonAvis(d, p, classes, a => a === 'interesse' || a === 'jyvais');
}
/** Passe 2 (P1 à P3) : « Masqués (n) » réaffichait tout l'agenda avec le masqué au milieu. Comme « Enregistrés » : la liste
 *  des seuls événements masqués, à venir, où qu'ils soient. */
export function masques(d: Donnees, p: Profil, classes: Trie[]): Trie[] {
  return selonAvis(d, p, classes, a => a === 'pas_pour_moi');
}
/** Un événement tel quel, sans raison (présélection d'Opus, choix d'Opus qu'A2 n'a pas gardé). */
export function trieBrut(d: Donnees, p: Profil, e: Evenement): Trie {
  const depart = p.depart_lat != null && p.depart_lon != null ? { lat: p.depart_lat, lon: p.depart_lon } : null;
  const { minutes, minutesMax, avion } = trajetDe(d, p, e, depart);
  const prochaine = e.seances.find(s => s >= aujourdhui()) ?? e.date_debut;
  const loin = !e.en_ligne && !(p.format !== 'sur_place' && e.visio === true) && minutes != null && !dansTrajet(minutesMax ?? minutes, p.temps_max_min);
  // D4 : même drapeau que classerA2, pour un choix d'Opus reconstruit ici (appliquerClassement).
  const sansRetour = loin && !dansExceptionnel(minutesMax ?? minutes!, limiteExceptionnelle(p)) && !retourPossible(d.trains, p.transport, e, minutesMax ?? minutes, avion);
  return { ...e, score: 0, raisons: [], minutes, minutesMax, ...(avion ? { avion } : {}), ...(sansRetour ? { sansRetour } : {}), zone: loin ? 'loin' : minutes == null && !e.en_ligne ? 'sans_lieu' : 'proche', exceptionnel: false, cercle: cercle(e.pays), avis: d.avis.get(e.id) ?? null, prochaine };
}
function selonAvis(d: Donnees, p: Profil, classes: Trie[], garder: (a: string | undefined) => boolean): Trie[] {
  const parId = new Map(classes.map(e => [e.id, e]));
  const depart = p.depart_lat != null && p.depart_lon != null ? { lat: p.depart_lat, lon: p.depart_lon } : null;
  const ajd = aujourdhui();
  const res: Trie[] = [];
  for (const { e } of d.prep) {
    const a = d.avis.get(e.id);
    if (!garder(a)) continue;
    const deja = parId.get(e.id);
    if (deja) { res.push(deja); continue; }
    const { minutes, minutesMax, avion } = trajetDe(d, p, e, depart);
    const prochaine = e.seances.find(s => s >= ajd) ?? e.date_debut;
    res.push({ ...e, score: 0, raisons: [], minutes, minutesMax, ...(avion ? { avion } : {}), zone: 'proche', exceptionnel: false, cercle: cercle(e.pays), avis: a ?? null, prochaine });
  }
  return res.sort((x, y) => x.prochaine.localeCompare(y.prochaine));
}
/** Classe les événements. En mode « relâché », rien n'est retiré pour le type, le format, la gratuité, l'écart ou la
 *  distance : chaque événement porte alors les motifs qui l'auraient masqué (agenda jamais vide, compteurs justes). */
export function classerAncien(d: Donnees, p: Profil, sujets0: Sujet[], opts: Options = {}, generalConnu?: Map<string, boolean>, nombresConnus?: Map<string, number>): Trie[] {
  const sujets = sujets0.map(s => avecTraductions(d, s));
  // Les empreintes restent sur les sujets d'origine (le sujet enrichi de ses traductions est un autre objet).
  const vecs = sujets0.map(s => s.vec);
  const vecDe = new Map(sujets.map((s, i) => [s, vecs[i]]));
  const format: Format = opts.format ?? ((p as any).format as Format) ?? 'les_deux';
  const eviter = p.eviter.map(normaliser);
  const depart = p.depart_lat != null && p.depart_lon != null ? { lat: p.depart_lat, lon: p.depart_lon } : null;
  const ajd = aujourdhui();
  // Un sujet qui correspond à plus de 12 % des événements est trop général : il pèse moins et ne suffit pas seul.
  // generalConnu : mesuré par l'appelant sur TOUS les événements quand il classe un sous-ensemble (voisins, R20).
  const nombres = nombresConnus ?? new Map(sujets.map(s => [s.mot, nombreDe(d, s)]));
  const general = generalConnu ?? new Map(sujets.map(s => [s.mot, (nombres.get(s.mot) ?? 0) > seuilGeneral(d)]));
  const domainesIci = sujets.filter(s => s.domaine);
  // Un domaine ne sert de contexte que si l'agenda le connaît assez pour en juger : une expression (« droit public », pas
  // « histoire ») qui trouve entre 5 et 40 événements (0,5 % de l'agenda au-delà). « Sociologia delle migrazioni » ou
  // « Kunstgeschichte », absents des textes ou trop larges, ne retirent rien.
  const domainePrecis = (s: Sujet) => s.termes[0]?.porteurs.length >= 2 && (nombres.get(s.mot) ?? 0) >= 5 && (nombres.get(s.mot) ?? 0) <= Math.max(40, d.prep.length * 0.005);
  const contexteDomaine = domainesIci.some(domainePrecis);
  const contexteLarge = domainesIci.some(s => (nombres.get(s.mot) ?? 0) >= 5);
  // Langues que la personne lit sans doute : français, anglais et celle de l'interface.
  const lues = new Set(['fr', 'en', p.langue]);
  // Tests à l'aveugle T8 : « histoire animale » affiché sur des séminaires de mines, par son terme proche « histoire
  // environnementale », qui était aussi un sujet de la personne. Un terme proche qui est lui-même un de ses sujets ne vaut
  // jamais pour un autre : l'événement est déjà là, sous son vrai nom.
  const siens = new Map<string, Sujet>(); for (const s of sujets) for (const k of s.affichage.keys()) if (!siens.has(k)) siens.set(k, s);
  const famillesPerso = new Set(sujets.flatMap(s => s.familles ?? []));
  const parPontVu = new Map<string, number>();
  const ctxJuge = contexteDisciplines(p.discipline);
  // Jugement de chaque sujet pour un événement : clé exacte, sinon repli (voir clesDeRepli).
  const repli = new Map<Sujet, Map<string, Jugement>[]>();
  const jugementDe = (s: Sujet, id: string): Jugement | undefined => {
    if (!d.jugements) return undefined;
    let l = repli.get(s);
    if (!l) {
      const cles = opts.jugementsExacts ? [cleJugement(s, ctxJuge)] : clesDeRepli(d.jugements, s, ctxJuge);
      l = cles.map(k => d.jugements!.get(k)).filter((x): x is Map<string, Jugement> => !!x);
      repli.set(s, l);
    }
    for (const m of l) { const x = m.get(id); if (x) return x; }
    return undefined;
  };

  const resultat: Trie[] = [], candidatsRelais: Trie[] = [];
  for (const x of d.prep) {
    const { e, champs } = x;
    const x0 = x;
    const { titre, resume, mots_cles: motsCles } = champs;
    const motifs: Motif[] = [];
    if (!p.types.includes(e.type)) motifs.push('type');
    if (horsFormat(e, format)) motifs.push('format');
    // « Sans les payants » : un prix non communiqué (le cas le plus courant pour un colloque) reste visible (P7).
    if (opts.gratuit && e.gratuit === false) motifs.push('gratuit');
    const valeurAvis = d.avis.get(e.id) ?? null;
    if (valeurAvis === 'pas_pour_moi' && !opts.avecEcartes) motifs.push('ecarte');
    if (motifs.length && !opts.relache) continue;
    const tout = `${titre} ${resume} ${motsCles}`;
    // Une personne suivie passe avant un mot à éviter (P4 : « climat » faisait disparaître l'intervention d'un collègue suivi).
    const suiviesIci = p.suivies.filter(nm => personneDans(e, nm));
    if (!suiviesIci.length && eviter.some(m => dans(tout, m))) continue;
    // Personne à éviter : intervenants, mais aussi titre et résumé (« Par Bruno Boidin, professeur… », P6).
    if (p.evitees.some(nm => personneDans(e, nm, true))) continue;

    const raisons: Raison[] = [];
    let score = 0;
    for (const nm of suiviesIci) { raisons.push({ genre: 'personne', libelle: nm }); score += 10; }
    let faibles = 0, forts = 0, domaineVu = false, synonymeTitre = false, seulMotCle = false, jugesP = 0, jugesV = 0;
    const domJuge = new Map<Sujet, 'P' | 'V' | 'H'>();
    let domainesP = 0, domaineRegles = 0, voisinMots = 0, jugesH = 0, regleForte = false;
    const fam = famillesPerso.size ? famillesDe(e, champs) : null;
    // Passe 2 (P3) : « ethics of artificial intelligence » et « AI ethics », deux sujets synonymes, comptaient deux fois le même
    // passage du titre (« éthique » + « artificielle ») : une médiation grand public à Chambéry passait « très pertinente ».
    // Un même passage au même endroit ne compte qu'une fois.
    const passagesVus = new Set<string>();
    // Sans étiquettes (événement arrivé depuis le dernier passage d'étiquetage), seul le texte visible fait foi.
    const affinite = (ds: Sujet) => champs.etiquettes.trim() ? confirme(ds, champs) : ds.termes.some(t => dans(tout, t.n));
    for (const s of sujets) {
      // Jugement de pertinence mis en commun (036) : quand il existe, il décide seul pour ce sujet, quels que soient les mots.
      // Pertinent : entre (comme un sujet dans le titre). Voisin : entre, marqué « sujet voisin », rangé après la liste.
      // Hors sujet : ce sujet ne compte pas pour cet événement, même si des mots correspondent. Sans jugement (événement
      // arrivé depuis le dernier passage), les règles ci-dessous s'appliquent. Un domaine jugé pertinent pèse comme un domaine
      // jugé pertinent ne compte que pour 1 : il ne fait jamais entrer seul un événement (mesuré sur la passe 3 : « Droit public »
      // jugé pertinent faisait entrer cinq séminaires de libertés publiques, tous hors sujet pour une spécialiste du droit
      // américain), mais deux domaines qui concordent, ou un domaine et un sujet voisin, suffisent.
      const jg = jugementDe(s, e.id);
      if (jg) {
        if (s.domaine) domJuge.set(s, jg.v);
        if (jg.v === 'H' && !s.domaine) jugesH++;
        if (jg.v === 'H' || (s.domaine && jg.v === 'V')) continue;
        const pert = jg.v === 'P';
        raisons.push({ genre: 'mot', libelle: s.mot, terme: '', ou: 'juge', juge: jg.r, juge_en: jg.re, ...(s.domaine ? { domaine: true } : {}), ...(pert ? {} : { voisin: true }) });
        // Un domaine d'un seul mot (« Histoire », « Anthropologie ») est trop large pour rattacher seul un événement.
        if (s.domaine) { score += 0.5; domaineVu = true; if ((s.termes[0]?.porteurs.length ?? 0) >= 2) domainesP++; }
        else if (pert) { score += 4; jugesP++; }
        else { score += 2; jugesV++; if (correspond(s, champs)?.ou === 'titre') voisinMots++; }
        continue;
      }
      const sim = similarite(vecDe.get(s), x);
      let m = correspond(s, champs);
      if (!m && s.prochesTraduits) {
        // Terme proche traduit dans le titre (voir avecTraductions) : seulement si les étiquettes tirées du contenu
        // rattachent l'événement à ce sujet ou à un autre sujet de la personne (« mouvement ouvrier », « histoire sociale »).
        const tr = procheTraduitDansTitre(s, champs);
        if (tr && champs.etiquettes.trim() && sujets.some(x => !x.domaine && confirme(x, champs))) m = { ou: 'titre', terme: tr, partiel: false, proche: true };
      }
      if (!m && s.domaine && domainePrecis(s) && s.termes[0].forts.length >= 2 && champs.etiquettes.trim() && confirme(s, champs)) {
        // Passe 2 (P2) : « Ce que la pandémie a fait au travail » (Paris) et « Violences et travail » (Rennes) manquaient à un
        // sociologue du travail : le domaine n'est pas écrit en entier, mais les étiquettes tirées du contenu le nomment
        // (« sociologie du travail ») et un de ses mots porteurs est dans le titre. Le domaine vaut alors comme dans un titre.
        // P4-03 : un mot ambigu (« travail » pour « sociologie du travail ») ne suffit pas seul dans le titre.
        // Un mot ambigu ne vaut que si le sens confirme (événement parmi les 5 % les plus proches du domaine) : « Violences et
        // travail » (séminaire de sociologie à Rennes) reste, « Travail exploratoire dans un projet Art et Science » non.
        const vd = vecDe.get(s), sd = similarite(vd, x);
        const sensOk = !!vd && sd != null && rangSens(d, vd, sd) < 0.05 * d.prep.length;
        const mot = s.termes[0].forts.find(f => (!motAmbigu(f) || sensOk) && champs.r.titre.includes(racine(f)));
        if (mot) m = { ou: 'titre', terme: mot, partiel: false };
      }
      // Tri par le sens. Un indice faible (résumé, mot-clé de la source, mots épars) que l'empreinte ne confirme pas ne
      // compte plus : « épistémologie » posé en mot-clé sur un atelier de sociolinguistique, un homonyme, un mot
      // d'une autre langue. Un sujet en entier dans le titre reste, quelle que soit la similarité.
      // Un terme proche n'est pas jugé ainsi : l'empreinte du seul sujet le rate souvent (« relations interspécifiques »
      // classe « Humanités et Animalités » au 583e rang), alors que le terme est choisi pour ce sujet.
      const vec = vecDe.get(s);
      if (m && sim != null && vec && !m.proche && !s.domaine && (m.ou !== 'titre' || m.partiel) && rangSens(d, vec, sim) > SENS.veto * d.prep.length) continue;
      // Sans mot commun, un événement parmi les tout plus proches du sujet dans l'agenda entre, dans n'importe quelle langue
      // (jamais pour un domaine seul, trop large : il sert de contexte, voir affinite).
      // Mesuré : l'empreinte seule fait entrer trois faux amis pour un vrai voisin (« La réparation en nature » pour
      // « anthropologie de la nature ») ; elle doit être confirmée par les étiquettes tirées du contenu (le sujet ou un de ses
      // équivalents, en français ou en anglais), deux indices indépendants dont aucun ne suffit seul.
      if (!m && !s.domaine && sim != null && vec && sim >= SENS.entree && rangSens(d, vec, sim) < SENS.entreeRang * d.prep.length
        && confirmeExact(s, champs)) m = { ou: 'sens', terme: '', partiel: false };
      if (!m) continue;
      if (m.proche && (siens.get(normaliser(m.terme)) ?? s) !== s) continue;
      // Un sujet d'une famille trouvé seulement par ses mots épars (« human » et « animal » dans « humans, animals, and
      // machines ») ne vaut que si l'événement est aussi de la famille.
      if (m.partiel && s.familles?.length && !s.familles.some(f => fam?.has(f))) continue;
      // P5-02 (passe 5) : sans jugement pour ce sujet, les règles seules ne font entrer dans la liste principale qu'un sujet
      // écrit en entier dans le titre (pas un équivalent, un mot épars, le résumé, les mots-clés du site ni le sens), et, pour
      // un sujet d'un seul mot (« régulation », « évaluation », « causalité »), seulement si l'événement relève aussi d'un des
      // domaines déclarés. Le reste va au mieux dans « Sujets voisins », en attendant le jugement (toutes les 30 min pour une
      // combinaison neuve). Mesuré sur la passe 5 : « régulation » amenait l'épissage alternatif et la génomique bactérienne
      // (P6), « droit animal » l'écopoétique russe et les animaux du Père-Lachaise par « animaux » ou « bêtes » (P10).
      const enEntier = m.ou === 'titre' && !m.partiel && !m.proche && normaliser(m.terme) === normaliser(s.mot);
      const unMot = (s.termes[0]?.porteurs.length ?? 0) < 2;
      const sansAppui = !s.domaine && (!enEntier || (unMot && domainesIci.length > 0 && !domainesIci.some(affinite)));
      raisons.push({ genre: 'mot', libelle: s.mot, terme: m.terme, ou: m.ou, ...(s.domaine ? { domaine: true } : {}), ...(m.proche ? { proche: true } : {}), ...(sansAppui ? { voisin: true } : {}) });
      // Un domaine (discipline) compte moitié : il suffit dans un titre, pas dans un résumé seul (P2 : le domaine ne servait à rien).
      // Test à l'aveugle T6 et T7 : posé tel quel en mot-clé par la source et confirmé par le contenu, il suffit aussi
      // (« Défis administratifs de l'État », mot-clé « droit public » ; séminaire d'Oxford, mot-clé « droit du travail »).
      // Un mot-clé que le site pose sur la plupart de ses annonces (« histoire du droit » sur 7 des 10 événements d'un institut)
      // ne compte pas pour cela : c'est la rubrique du site, pas le sujet de l'événement.
      // Seulement pour un domaine précis : une expression (« droit public », pas « histoire » ni « sociologie », posés en
      // mot-clé sur des centaines d'annonces) qui trouve peu d'événements (40 au plus, ou 0,5 % de l'agenda).
      const precis = !!s.domaine && s.termes[0]?.porteurs.length >= 2 && (nombres.get(s.mot) ?? 0) <= Math.max(40, d.prep.length * 0.005);
      const plein = m.ou === 'titre' || (precis && m.ou === 'mots_cles' && !m.partiel && confirme(s, champs)
        && champs.themes.some(th => !champs.rubriques?.has(th) && s.termes.some(t => expressionDans(th, t.n))));
      if (!s.domaine && m.ou === 'titre' && !m.partiel && !m.proche) regleForte = true;
      const passage = `${m.ou}|${normaliser(m.terme)}`;
      if (passagesVus.has(passage)) continue;
      passagesVus.add(passage);
      const parSens = m.ou === 'sens';
      const apport = (plein ? 4 : 2) * (general.get(s.mot) ? 0.4 : 1) * (m.partiel ? 0.75 : 1) * (m.proche ? 0.5 : 1) * (s.domaine ? 0.5 : 1);
      score += apport;
      if (s.domaine) domaineRegles += apport;
      if (s.domaine) domaineVu = true;
      // Un sujet courant (plus de 6 événements dans l'agenda) trouvé seulement dans le résumé, les mots-clés de la source ou
      // par des mots épars du titre (« plateformes participatives » et le mot-clé « numérique » pour « plateformes
      // numériques ») : indice faible. Un sujet trouvé en entier dans le titre, ou un sujet rare trouvé en entier : indice fort.
      // Exception : un synonyme dans un titre de la langue de la personne (« plateformes en ligne » pour « plateformes
      // numériques » : une thèse de sémiologie du direct pour une juriste du travail, T7) reste faible ; une traduction
      // (« storia orale » dans un titre italien) reste forte.
      // Passe 2 (T7 rejoué) : « digital platforms » dans le titre anglais d'un séminaire d'économie industrielle comptait fort
      // pour une juriste du travail. La traduction dans un titre étranger ne compte forte que si l'événement relève aussi d'un
      // domaine précis de la personne, quand elle en a un.
      // Une entrée par le sens est un indice faible : elle passe la règle du domaine ci-dessous comme les autres.
      else if (parSens) faibles++;
      else if (m.ou === 'titre' && !m.partiel && (normaliser(m.terme) === normaliser(s.mot) || ((e.langue ?? 'fr') !== p.langue && (!contexteDomaine || domainesIci.some(affinite)))) || !m.partiel && (nombres.get(s.mot) ?? 0) <= 6) forts++;
      else { faibles++; if (m.ou === 'titre') synonymeTitre = true; if (m.ou === 'mots_cles') seulMotCle = true; }
    }
    // Tests à l'aveugle T6 et T7 (01/12/2026) : « droit comparé » envoyait une publiciste vers la procédure civile, le droit
    // international privé ou la procédure pénale internationale, et « plateformes numériques » une juriste du travail vers des
    // études kurdes ou le folklore numérisé. Quand la personne a déclaré ses domaines, un indice faible seul (sans autre sujet)
    // ne suffit que si l'événement relève aussi d'un de ses domaines : trouvé dans le texte, ou dans les étiquettes tirées du contenu.
    // Pour un synonyme ou des mots épars dans le titre, le grand champ du domaine suffit (« histoire » pour « Histoire contemporaine », « droit »
    // pour « Droit social ») : le séminaire « Histoire du travail » reste pour un historien du mouvement ouvrier.
    // Sans étiquettes (événement arrivé depuis le dernier passage d'étiquetage), seul le texte visible fait foi.
    const champ = (ds: Sujet) => synonymeTitre && ds.termes[0]?.porteurs[0] ? ` ${champs.etiquettes} ${champs.titre} ${champs.mots_cles} `.includes(' ' + ds.termes[0].porteurs[0] + ' ') : false;
    // Passe 2 (P3, philosophe des sciences) : la moitié de la liste ne tenait qu'au mot-clé « épistémologie » posé par la
    // source (sociolinguistique à Tours, athéisme, savoirs de l'entraînement). Ses domaines (« Philosophy ») sont trop larges
    // pour servir de contexte précis, mais l'agenda les connaît : un mot-clé de source seul ne suffit alors que si
    // l'événement relève aussi d'un de ces domaines (dans le texte ou les étiquettes, traductions comprises).
    const contexte = contexteDomaine || (seulMotCle && contexteLarge);
    if (faibles === 1 && !forts && !domaineVu && !jugesP && !jugesV && !suiviesIci.length && contexte && !domainesIci.some(ds => affinite(ds) || champ(ds))) score = 0;
    // Le jugement ne connaît que le texte du sujet (rien de personnel) : « droit comparé » est bien le sujet d'une étude de droit
    // pénal comparé, que la privatiste écarte. Un seul sujet jugé pertinent, sans autre appui, sur un événement que les
    // domaines de la personne ont tous été jugés ne pas couvrir (au moins un jugé, aucun pertinent ni voisin), ne vaut que
    // « voisin ».
    const domJuges = [...domJuge.values()];
    if (jugesP === 1 && domJuges.length && domJuges.every(v => v === 'H') && !suiviesIci.length && !raisons.some(r => r.genre === 'mot' && r.ou !== 'juge')) {
      for (const r of raisons) if (r.ou === 'juge' && !r.domaine) r.voisin = true;
      score -= 2; jugesV++; jugesP = 0;
    }
    // P4-03 (passe 4, 02/12/2026) : quand le jugement existe, il prime. Un événement jugé hors sujet pour au moins un des sujets
    // de la personne, et pertinent ou voisin pour aucun, n'entre plus par un indice faible des règles (mots épars, résumé,
    // mot-clé de la source, terme proche, famille) d'un autre sujet non jugé ; seul un sujet en entier dans le titre le garde.
    if (jugesH && !jugesP && !jugesV && !regleForte && !suiviesIci.length) score = 0;
    // Quand un sujet est jugé, un domaine non jugé trouvé par les mots n'ajoute rien : sinon il rendait « très pertinent » (5)
    // un sujet jugé pertinent, et un colloque en roumain à Chișinău entrait pour sa visio (passe 2, P2).
    if (jugesP || jugesV) score -= domaineRegles;
    // Un événement que seul un domaine jugé pertinent rattache à la personne (aucun sujet) : « dans ta discipline, hors de tes
    // sujets ». Il entre comme voisin (rubrique « Sujets voisins »), jamais dans la liste : mesuré sur la passe 3, « Droit
    // public » y faisait entrer cinq séminaires de libertés publiques hors sujet pour une spécialiste du droit américain, alors
    // que « sociologie du travail » y gardait « Ce que la pandémie a fait au travail ».
    if (domainesP && !jugesP && !jugesV && !suiviesIci.length && !raisons.some(r => r.genre === 'mot' && !r.domaine)) {
      for (const r of raisons) if (r.ou === 'juge' && r.domaine) r.voisin = true;
      score = Math.max(score, 3); jugesV++;
    }
    // Un événement qui n'entre que par un sujet jugé « voisin » demande un second appui (un autre sujet voisin, un domaine jugé
    // pertinent) : mesuré sur la passe 3, un voisin seul était hors sujet pour le testeur une fois sur deux.
    // Un domaine jugé voisin, ou non jugé mais que l'événement nomme (texte ou étiquettes), vaut aussi appui (« L'Indépendance
    // américaine » pour « droit américain » et « Droit public »).
    // Un sujet voisin que les mots du sujet trouvent aussi dans le titre de l'événement vaut appui (« L'Indépendance américaine »).
    else if (jugesV && !jugesP && !suiviesIci.length && score < 3 && !domainesP && !voisinMots && !raisons.some(r => r.genre === 'mot' && !r.voisin && !r.domaine)
      && !domainesIci.some(ds => { const v = domJuge.get(ds); return v ? v !== 'H' : affinite(ds); })) score = 0;
    // Famille d'un sujet (voir famillesDe) : une fois par famille, au nom du premier sujet de la famille qui n'a rien trouvé
    // lui-même ; rien si un sujet de la famille est déjà trouvé en toutes lettres.
    let familleForte = false;
    if (fam?.size) {
      const vues = new Set(sujets.filter(s => raisons.some(r => r.genre === 'mot' && r.libelle === s.mot)).flatMap(s => s.familles ?? []));
      // Le sujet le plus propre à la famille donne son nom à la raison (« histoire rurale » plutôt qu'« histoire de l'élevage »
      // pour un colloque d'histoire agraire).
      for (const s of [...sujets].sort((a, b) => (a.familles?.length ?? 9) - (b.familles?.length ?? 9))) {
        const f = (s.familles ?? []).find(x => fam.has(x) && !vues.has(x));
        if (!f) continue;
        // Un sujet jugé pour cet événement (036) a déjà décidé : sa famille ne le fait pas revenir par la bande.
        if (jugementDe(s, e.id)) continue;
        // P4-03 (passe 4) : quand un autre sujet de la même famille a été jugé hors sujet pour cet événement et qu'aucun ne l'a
        // été pertinent ou voisin, le jugement prime : la famille ne le fait pas entrer (« Animal culte », exposition, jugée
        // hors sujet pour « bien-être animal », revenait par la famille « animal » au nom de « droit animalier »).
        const jgFam = sujets.filter(x => x.familles?.includes(f)).map(x => jugementDe(x, e.id)).filter(Boolean) as Jugement[];
        if (jgFam.length && jgFam.every(j => j.v === 'H')) { vues.add(f); continue; }
        vues.add(f);
        const h = fam.get(f)!;
        // P5-02 : un terme de la famille ne fait entrer dans la liste principale que s'il est fort, dans le titre, et que la famille
        // est au cœur du profil (3 sujets au moins) ou que l'événement relève d'un domaine déclaré ; sinon voisin (P10, juriste :
        // « splendeur des bêtes », Damasio, écopoétique russe entraient par « bêtes » ou « animales » dans le titre).
        raisons.push({ genre: 'mot', libelle: s.mot, terme: h.terme, ou: h.ou, proche: true, famille: true, ...(s.domaine ? { domaine: true } : {}), ...(h.fort && h.ou === 'titre' && (sujets.filter(x => x.familles?.includes(f)).length >= 3 || !domainesIci.length || domainesIci.some(affinite)) ? {} : { voisin: true }) });
        // Un terme fort dans le titre (« relations entre espèces », « Animalités ») pour quelqu'un dont plusieurs sujets sont
        // de la famille (4 sur 6 pour l'anthropologue T9) pèse comme un sujet dans le titre (4), sans être « très pertinent »
        // à lui seul (5) : il ne fait pas venir de loin un événement voisin.
        const n = sujets.filter(x => x.familles?.includes(f)).length;
        // P4-03 (passe 4) : un terme faible de la famille (« animaux », « Tiere », « Birds », « bêtes ») ne suffit plus seul :
        // il faut un second indice, ici le sens (l'événement parmi les 3 % les plus proches d'un sujet de la famille).
        // Mesuré sur P10 (droit animalier) : 12 hors sujet sur 20, presque tous entrés ainsi (expositions, archéologie).
        const procheParSens = () => sujets.some(x => x.familles?.includes(f) && vecDe.get(x) && (() => { const sm = similarite(vecDe.get(x), x0); return sm != null && rangSens(d, vecDe.get(x)!, sm) < 0.03 * d.prep.length; })());
        score += h.fort && h.ou === 'titre' ? 2 + Math.min(2, n - 1) : h.fort || procheParSens() ? 2 : 1;
        // … mais il a sa place parmi les lointains (Sophie Chao à Stockholm, l'atelier d'Aarhus sur les interfaces humain-animal).
        if (h.fort && n >= 3) familleForte = true;
      }
    }
    let parPont = false;
    if (score < 2 && p.curiosite > 0) {
      const pt = pontDans(d, champs, sujets, fam);
      // Tests à l'aveugle T9 : un seul pont (« histoire environnementale ») ramenait cinq événements hors sujet (mines,
      // forêts d'Algérie, revue Romantisme). Trois événements au plus par pont, en plus du second indice exigé par pontDans.
      const n = pt ? parPontVu.get(pt.equivalent) ?? 0 : 0;
      if (pt && n < 3) {
        parPontVu.set(pt.equivalent, n + 1);
        raisons.splice(0, raisons.length, { genre: 'pont', libelle: pt.equivalent, source: pt.mot_source, discipline: pt.discipline });
        score = 2; parPont = true;
      }
    }
    if (score < 2) continue;

    const { minutes, minutesMax, avion } = trajetDe(d, p, e, depart);
    const personne = raisons.some(r => r.genre === 'personne');
    // Tests à l'aveugle T7 : le colloque sur le salariat des plateformes (sujet en entier dans le titre, plus le domaine
    // « droit du travail » en mot-clé : 5) n'était même pas dans les lointains. Un sujet dans le titre plus un domaine suffit.
    const tresPertinent = score >= 5 || personne;
    let zone: Zone, exceptionnel = false;
    // F09 : « Sur place et en visio » contient tout ce que montre « En visio » : un événement lointain qu'on peut
    // suivre en visio est dans l'agenda, sauf si la personne ne veut que du sur place.
    // Tests à l'aveugle du 01/12/2026 (T1, T2) : un colloque en roumain à Chișinău, gardé pour sa visio, venait en tête de
    // la liste d'une historienne de Lyon et d'un sociologue de Rennes. Une visio lointaine (au-delà du trajet exceptionnel,
    // ou lieu inconnu) dans une langue que la personne ne lit sans doute pas reste dans « plus loin », sauf personne suivie
    // ou correspondance forte.
    const langueEtrangere = !!e.langue && !lues.has(e.langue);
    // Passe 2 (P2) : le colloque en roumain de Chișinău (6 h de Rennes) restait en tête : la règle ne visait que les visios
    // au-delà du trajet EXCEPTIONNEL (7 h). Une visio est « lointaine » dès qu'elle est au-delà du trajet habituel : c'est
    // seulement pour sa visio qu'elle entre dans la liste.
    const visioLointaine = !e.en_ligne && e.visio === true && (minutes == null || !dansTrajet(minutesMax ?? minutes, p.temps_max_min));
    if (langueEtrangere && visioLointaine && !tresPertinent && format !== 'visio') zone = 'loin';
    else if (e.en_ligne || (format !== 'sur_place' && e.visio === true)) zone = parPont ? 'ailleurs' : 'proche';
    else if (minutes == null && horsEuropeSansLieu(e)) { if (tresPertinent || familleForte) zone = 'loin'; else if (opts.relache) { zone = 'loin'; motifs.push('trajet'); } else continue; }
    else if (minutes == null) zone = 'sans_lieu';
    else if (dansTrajet(minutesMax ?? minutes, p.temps_max_min)) zone = parPont ? 'ailleurs' : 'proche';
    // Passe 3 (P3-08) : le trajet exceptionnel (le double du trajet habituel, posé sans être demandé) ne fait entrer dans la
    // liste que les événements très pertinents (sujet en entier dans le titre avec le domaine, ou personne suivie), jamais
    // un vol (Nicosie, Lisbonne), et la fiche le dit en tête (« Trajet exceptionnel »). Choix : on le garde, parce qu'il
    // fait remonter le meilleur événement d'un profil qui n'a presque rien près de chez lui (Méda à Nantes, passe 2).
    else if (dansExceptionnel(minutesMax ?? minutes, p.temps_exception_min)) { zone = tresPertinent && !avion ? 'proche' : 'loin'; exceptionnel = true; }
    else if (tresPertinent || familleForte) zone = 'loin';
    else if (opts.relache) { zone = 'loin'; motifs.push('trajet'); }
    else continue;

    const prochaine = e.seances.find(s => s >= ajd) ?? e.date_debut;
    // Corps de l'agenda ou rubrique « Sujets voisins » (voir rubriquesListe). P4-01 (passe 4, 02/12/2026) : exiger 5 points
    // des règles pour entrer dans le corps sans jugement vidait la liste de tout compte neuf (aucun jugement encore pour sa
    // combinaison sujet et disciplines) : 0 ou 1 événement dans le corps chez les 10 testeurs, même un sujet mot pour mot
    // dans le titre. Retour à la décision des règles : un événement n'est voisin que si des sujets jugés voisins le font
    // entrer et que rien ne le rend pertinent (sujet jugé pertinent, sujet trouvé par les règles sans jugement, personne
    // suivie, pont). Le jugement, quand il existe (clé exacte ou repli), décide pour son sujet.
    // P5-02 (passe 5, 02/12/2026) : le domaine déclaré sert à juger et à ordonner, il ne fait plus entrer un événement à lui
    // seul dans la liste principale. Seuls un sujet (trouvé par les règles ou jugé pertinent) ou une personne suivie y font
    // entrer ; un événement que seul le domaine rattache va au mieux dans « Sujets voisins ». Mesuré sur la passe 5 : « Droit
    // public » faisait entrer la laïcité, le contentieux électoral, Rosanvallon (P10 : 13 hors sujet sur 20), « Histoire
    // contemporaine » les Balkans, le País Valencià, la RDA (P1).
    const parLeSeulDomaine = !personne && !parPont && !raisons.some(r => r.genre === 'mot' && !r.domaine);
    const voisin = parLeSeulDomaine || (!jugesP && !personne && !parPont && !raisons.some(r => r.genre === 'mot' && !r.voisin && !r.domaine));
    // P5-01 (passe 5, 02/12/2026) : un événement au cœur des sujets (sujet jugé pertinent, ou sujet en entier dans le titre),
    // au-delà du trajet, restait dans les lointains, tout en bas et derrière un lien (« Un (im)possible salariat ? » pour la
    // juriste du travail, « Droit animal et éthologie », LEST-Céreq). Il a sa rubrique visible dans la liste, « Loin mais
    // au cœur de tes sujets » (au plus COEUR_MAX, les mieux notés), sauf en avion.
    const coeur = zone === 'loin' && !voisin && !parPont && !avion && (jugesP > 0 || regleForte) && score >= 4;
    resultat.push({ ...e, score, raisons, minutes, minutesMax, ...(avion ? { avion } : {}), zone, exceptionnel, cercle: cercle(e.pays), avis: valeurAvis, prochaine, ...(opts.relache ? { motifs } : {}), ...(voisin ? { voisin } : {}), ...(coeur ? { coeur } : {}) });
    // Relais (voir plus bas) : seulement un événement qui relève aussi d'un des domaines déclarés (« sociologie du droit »
    // pour un sociologue, pas « économie industrielle » ni « sociolinguistique »).
    if (zone === 'loin' && exceptionnel && !avion && !parPont && score >= 4 && (!domainesIci.length || domainesIci.some(affinite))) candidatsRelais.push(resultat[resultat.length - 1]);
  }
  return finaliser(resultat, candidatsRelais, p, opts);
}

/** Fin commune des deux tris (ancien et A2) : relais du trajet exceptionnel, doublons, « loin mais au cœur », ponts. */
/** Exporté pour les tests (tests/c3-cycles.test.ts) ; usage interne au tri. */
export function finaliser(resultat: Trie[], candidatsRelais: Trie[], p: Profil, opts: Options): Trie[] {
  // Passe 2 (P2, sociologue du travail à Rennes) : rien sur place dans son trajet, seulement des visios lointaines, et le
  // meilleur événement de la liste (« Un (im)possible salariat ? », Strasbourg, sujet en entier dans le titre) rangé au-delà.
  // Quand le trajet habituel contient moins de 3 événements sur place, ceux du trajet exceptionnel qui ont un sujet en
  // entier dans le titre (score de 4 au moins) entrent dans la liste, comme les « très pertinents ».
  // D3 (22/12/2026) : ce décompte garde la limite stricte. La tolérance de 5 min fait entrer des événements, elle ne doit pas
  // en retirer : avec elle, un voisin à 2 h 05 suffisait à couper le relais (P7 : « Un (im)possible salariat » repartait dans
  // les lointains ; P6 perdait 3 événements, mesure de référence du 22/12).
  const surPlace = resultat.filter(r => r.zone === 'proche' && !r.en_ligne && r.minutes != null && (r.minutesMax ?? r.minutes) <= p.temps_max_min).length;
  if (surPlace < 3) for (const r of candidatsRelais) r.zone = 'proche';
  // R17 (30/11/2026) : un doublon a le même jour, le même titre en entier ET le même endroit (ville, sinon point arrondi
  // à 10 km environ, sinon lieu). Avant, deux « Research Colloquium » du même jour dans deux universités se fondaient en un,
  // et celui de la ville de la personne pouvait disparaître. Les vrais doublons entre sources sont déjà fusionnés à l'import.
  // « Genève » et « Genève - Suisse » sont la même ville (tests à l'aveugle T6 : la même conférence deux fois).
  const ouEst = (r: Trie) => normaliser((r.ville || '').split(/\s+[-–(,]\s*|,/)[0]) || (r.lat != null && r.lon != null ? `${Number(r.lat).toFixed(1)},${Number(r.lon).toFixed(1)}` : normaliser(r.lieu || ''));
  const vus = new Set<string>();
  // Passe 2 (P3) : « Parlement du Paysage : Illusions scientifiques » et « Parlement du Paysage à la Maison de la Culture :
  // Illusions scientifiques » (même jour, même heure, même ville, deux sources) s'affichaient deux fois et faisaient un faux
  // « déplacement qui vaut le coup ». Même jour, même heure de début et même endroit : les mots du titre le plus court tous
  // dans le plus long (4 mots porteurs au moins) suffisent.
  const parCreneau = new Map<string, { mots: Set<string>; r: Trie }[]>();
  // P4-11 (passe 4, 02/12/2026) : doublons et séances d'un même cycle. L'appel « Tote Tiere und (gestörte) Ordnung » deux
  // fois (l'un suivi de « (online, 12 Mar 27) »), le webinaire du GRRIS deux fois (en ligne et à Saint-Étienne), quatre
  // séances du séminaire d'histoire du travail (« séance de février », « de mars »…) dans les 20 premiers. Un titre se
  // compare sans sa précision finale entre parenthèses ni sa mention de séance ; on garde la séance la plus proche.
  // D15 (tests C1, 14/12/2026) : « Deuxième séance … de l'axe transversal », « … (6) », « … | 4 » : le rang de la séance ne
  // distingue pas un événement d'un autre. (La ligne d'avant portait un caractère de contrôle à la place de \b : la mention
  // de séance n'était jamais retirée.)
  const titreBase = (t: string) => normaliser(t.replace(/\s*[,:–-]\s*(s[ée]ance|session|sitzung|sesi[óo]n)\b.*$/i, '').replace(/\s*\([^()]*\)\s*$/, '')
    .replace(/^\s*(premi[èe]re|deuxi[èe]me|troisi[èe]me|quatri[èe]me|cinqui[èe]me|sixi[èe]me|septi[èe]me|huiti[èe]me|neuvi[èe]me|dixi[èe]me|derni[èe]re|\d+(e|er|re|[èe]me)?)\s+s[ée]ance\s+/i, '')
    .replace(/\s*[|│]\s*\d+\s*$/, '').replace(/\(\s*\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}\s*\)/g, ''));
  const seance = (t: string) => /[,:–-]\s*(s[ée]ance|session|sitzung|sesi[óo]n)\b/i.test(t);
  // F9 (passe C3, 24/12/2026) : une fiche regroupée sous une autre le même jour (même événement, ou cycle et sa séance) lui
  // laisse son identifiant (fusionnes : un choix d'Opus qui la visait passe à la fiche montrée, au lieu de la faire revenir
  // en double, Z2-10 « Penser le maritime » et sa séance 5) et, pour un même événement, la page de sa source (autresLiens).
  const vusBase = new Map<string, Trie>();
  const fusionner = (perdu: Trie, garde: Trie | undefined, memeEvt: boolean) => {
    if (!garde || garde === perdu) return;
    const g = garde as Trie & { fusionnes?: string[] };
    g.fusionnes = [...new Set([...(g.fusionnes ?? []), perdu.id, ...((perdu as Trie & { fusionnes?: string[] }).fusionnes ?? [])])];
    if (memeEvt && perdu.lien && perdu.lien !== garde.lien && !(garde.autresLiens ?? []).some(x => x.lien === perdu.lien))
      garde.autresLiens = [...(garde.autresLiens ?? []), { lien: perdu.lien, source: perdu.source }, ...(perdu.autresLiens ?? [])];
  };
  const parDate = [...resultat].sort((a, b) => a.prochaine.localeCompare(b.prochaine));
  const gardes = new Set(parDate.filter(r => {
    const b = titreBase(r.titre);
    if (b.split(' ').length < 2) return true;
    // Même appel (même titre de base, même date limite), même événement le même jour (en ligne ou sur place), ou séance
    // suivante d'un même cycle au même endroit.
    // Le même jour : même endroit, ou l'un des deux en ligne (deux « Research Colloquium » dans deux villes restent, R17).
    const jour = estEcheance(r) ? [`a|${b}|${r.date_limite}`] : r.en_ligne ? [`jo|${b}|${r.date_debut}`, `jp|${b}|${r.date_debut}`] : [`j|${b}|${r.date_debut}|${ouEst(r)}`, `jo|${b}|${r.date_debut}`];
    // P5-02 (passe 5, P8) : cinq séances du « Séminaire Histoire environnementale des mondes islamiques pré-modernes : … »
    // dans les 20 premiers. Un séminaire ou un cycle dont seul le thème de la séance change après « : » est regroupé sous sa
    // prochaine séance (même début de titre, 4 mots porteurs au moins, même endroit).
    const cyc0 = /^(s[ée]minaire|cycle|seminar|webinaire|webinar)\b/i.test(r.titre) && r.titre.includes(':') ? normaliser(r.titre.split(':')[0]) : '';
    // D15 : « Penser le maritime | 4 : Santé en mer » puis « | 5 : Les rites de mort… » : un cycle numéroté après « | ».
    const cycBarre = /^(.{6,}?)\s*[|│]\s*\d+\b/.exec(r.titre);
    const cyc = cyc0 && porteursDe(cyc0).length >= 4 ? cyc0 : cycBarre && porteursDe(normaliser(cycBarre[1])).length >= 2 ? normaliser(cycBarre[1]) : '';
    // D15 : le même titre (3 mots porteurs au moins) au même endroit à d'autres dates est une séance d'un même cycle
    // (« Histoire sociale, culturelle et politique de l'économie » quatre fois dans les 8 premiers, Y4).
    const memeTitre = porteursDe(b).length >= 3;
    const cles = [...jour, ...(seance(r.titre) || memeTitre ? [`c|${b}|${ouEst(r)}`] : []), ...(cyc ? [`y|${cyc}|${ouEst(r)}`] : [])];
    const deja = cles.find(k => vusBase.has(k));
    if (deja) { const g = vusBase.get(deja)!; fusionner(r, g, g.prochaine === r.prochaine && !deja.startsWith('y|') && !deja.startsWith('c|')); return false; }
    const note = (k: string) => { if (!vusBase.has(k)) vusBase.set(k, r); };
    if (estEcheance(r)) note(jour[0]);
    else if (r.en_ligne) note(`jo|${b}|${r.date_debut}`);
    else { note(jour[0]); note(`jp|${b}|${r.date_debut}`); }
    note(`c|${b}|${ouEst(r)}`);
    if (cyc) note(`y|${cyc}|${ouEst(r)}`);
    return true;
  }).map(r => r.id));
  // F9 (Z2-10, passe C3 du 24/12/2026) : « Workshops in Maritime History for Early Career Scholars » du 12/01 au 13/04, sans
  // heure (le cycle), et « Workshops in Maritime History for Early Career Scholars : TESTING THE WATERS… » le 09/02 (une
  // séance) : le cycle comptait en plus de ses séances. Une fiche dont le titre entier (4 mots porteurs au moins) est le début
  // d'autres titres suivi de « : », étalée sur plusieurs jours ou sans heure, et qui contient l'une de ces séances (sans lieu
  // ou au même endroit), est retirée sous sa prochaine séance. Les séances restent chacune visibles ; une fiche du même titre
  // seul avec une heure et un seul jour (« Démocratie et capitalisme aux États-Unis » le 31/03 à 14 h 30) est une séance.
  const seancesDe = new Map<string, Trie[]>();
  for (const r of parDate) if (gardes.has(r.id) && / : |: /.test(r.titre)) {
    const k = normaliser(r.titre.split(/\s?:\s/)[0]);
    if (porteursDe(k).length >= 4) { const l = seancesDe.get(k) ?? []; l.push(r); seancesDe.set(k, l); }
  }
  for (const r of parDate) {
    const l = seancesDe.get(normaliser(r.titre));
    if (!l || !gardes.has(r.id) || estEcheance(r)) continue;
    const fin = r.date_fin && r.date_fin > r.date_debut ? r.date_fin : r.date_debut;
    if (fin === r.date_debut && r.heure_debut) continue;
    const s = l.find(x => x !== r && x.prochaine >= r.prochaine && x.date_debut <= fin && (!r.ville || x.en_ligne || ouEst(x) === ouEst(r)));
    if (s) { gardes.delete(r.id); fusionner(r, s, false); }
  }
  // D15 (tests C1) : « Penser le maritime » (sans horaire) et « Penser le maritime | 4 : Santé en mer » le même jour au même
  // endroit : les mots porteurs du titre le plus court (2 au moins) tous dans le plus long, l'un des deux sans horaire. On
  // garde celui qui a l'horaire, sinon le titre le plus long.
  const parJourLieu = new Map<string, Trie[]>();
  for (const r of resultat) if (gardes.has(r.id) && !estEcheance(r)) { const k = r.prochaine + '|' + ouEst(r); const l = parJourLieu.get(k) ?? []; l.push(r); parJourLieu.set(k, l); }
  for (const l of parJourLieu.values()) if (l.length > 1) for (const a of l) for (const c of l) {
    if (a === c || !gardes.has(a.id) || !gardes.has(c.id) || (a.heure_debut && c.heure_debut)) continue;
    const na = normaliser(a.titre), nc = normaliser(c.titre);
    const ma = new Set(porteursDe(na)), mc = new Set(porteursDe(nc));
    const debut = na.split(' ').length >= 2 && nc.startsWith(na + ' ');
    if (!debut && (ma.size < 2 || ma.size > mc.size || ![...ma].every(m => mc.has(m)))) continue;
      const [perdu, garde] = !a.heure_debut ? [a, c] : [c, a];
      gardes.delete(perdu.id); fusionner(perdu, garde, false);
  }
  const vusTrie = new Map<string, Trie>();
  const sansDoublon = resultat.filter(r => {
    if (!gardes.has(r.id)) return false;
    const k = r.date_debut + '|' + normaliser(r.titre) + '|' + ouEst(r);
    if (vus.has(k)) { fusionner(r, vusTrie.get(k), true); return false; }
    vus.add(k); vusTrie.set(k, r);
    if (r.heure_debut) {
      const c = r.date_debut + '|' + r.heure_debut + '|' + ouEst(r);
      const mots = new Set(porteursDe(normaliser(r.titre)));
      const deja = parCreneau.get(c) ?? [];
      const inclus = (a: Set<string>, b: Set<string>) => a.size >= 4 && [...a].every(m => b.has(m));
      const x = deja.find(x => inclus(x.mots, mots) || inclus(mots, x.mots));
      if (x) { fusionner(r, x.r, true); return false; }
      deja.push({ mots, r }); parCreneau.set(c, deja);
    }
    return true;
  });
  resultat.splice(0, resultat.length, ...sansDoublon);
  const COEUR_MAX = 6;
  const gardesCoeur = new Set(resultat.filter(r => r.coeur && !estEcheance(r)).sort((a, b) => b.score - a.score || a.prochaine.localeCompare(b.prochaine)).slice(0, COEUR_MAX).map(r => r.id));
  for (const r of resultat) if (r.coeur && !gardesCoeur.has(r.id)) delete r.coeur;
  const ailleursMax = opts.relache ? Infinity : p.curiosite === 2 ? 12 : p.curiosite === 1 ? 4 : 0;
  const ailleurs = new Set(resultat.filter(r => r.zone === 'ailleurs').sort((a, b) => b.score - a.score).slice(0, ailleursMax).map(r => r.id));
  return resultat.filter(r => r.zone !== 'ailleurs' || ailleurs.has(r.id)).sort((a, b) => a.prochaine.localeCompare(b.prochaine));
}

// ---------- Tri A2 : une note par événement et par profil (02/12/2026, choix de Nathan) ----------
// Remplace la porte d'entrée par règles (classerAncien) : chaque sujet donne une force de correspondance de 0 à 1 à partir
// de plusieurs indices (mots, jugement IA mis en commun, sens, famille), le meilleur sujet compte en entier et chaque autre
// sujet touché ajoute un bonus (intérêts croisés), le tout multiplié par la proximité de discipline (src/lib/proximite.ts,
// paliers sur la hiérarchie OpenAlex). La note range l'événement dans une des deux bandes visibles, « Au cœur de tes sujets »
// ou « À côté de tes sujets » (voisin), ou l'écarte. Le jugement IA n'est plus qu'un indice : un « hors sujet » baisse la
// force d'un sujet sans effacer un sujet écrit en entier dans le titre. Un mot seul et ambigu (« animal », « droit »,
// « régulation ») ne compte que dans une discipline proche (même sous-champ ou même champ).
// Réglage : profils P1 à P5 de la mesure de référence ; contrôle : P6 à P10 (ETAT-DE-L-ART.md, « Tri A2 »).
// TRI_A2=off (variable d'environnement) remet l'ancien tri.
export const A2 = {
  beta: 0.3,          // part de chaque autre sujet touché
  betaDomaine: 0.15,  // part d'un domaine déclaré trouvé dans l'événement
  accord: 0.1,        // bonus par indice concordant (mots, jugement, sens) au-delà du meilleur
  // Un seul sujet jugé pertinent par l'IA (0,85) ne suffit plus pour « Au cœur » : il faut le sujet écrit dans le titre, un
  // second indice concordant ou un second intérêt touché. Mesuré sur P1 à P5 avec jugements, 10 premiers : 4,09 pertinents
  // à 0,6, 6,28 à 0,9 (P1 : expositions et cours d'histoire coloniale jugés « pertinents » pour un seul sujet).
  coeur: 0.9,         // note minimale de la bande « Au cœur »
  cote: 0.35,         // note minimale de la bande « À côté »
  tres: 1.0,          // « très pertinent » : peut venir du trajet exceptionnel
  // P8-03 : un événement de son laboratoire ou de son établissement qui touche déjà un de ses sujets (jamais sans).
  labo: 1.15,
};
// A2_REGLAGE (JSON, mesures seulement) : essai d'autres valeurs sans toucher au code.
if (process.env.A2_REGLAGE) Object.assign(A2, JSON.parse(process.env.A2_REGLAGE));
/** D3 (tests C1, 14/12/2026) : entrées par le seul domaine déclaré, au plus. */
export const DOMAINE_SEUL_MAX = 30;
export const triA2Actif = () => process.env.TRI_A2 !== 'off';
export function classer(d: Donnees, p: Profil, sujets0: Sujet[], opts: OptionsA2 = {}, generalConnu?: Map<string, boolean>, nombresConnus?: Map<string, number>): Trie[] {
  return marquerLaboHorsListe(triA2Actif() ? classerA2(d, p, sujets0, opts, generalConnu, nombresConnus) : classerAncien(d, p, sujets0, opts, generalConnu, nombresConnus));
}

type IndiceA2 = { v: number; ou: NonNullable<Raison['ou']>; terme: string; proche?: boolean; jg?: Jugement };
export type DetailA2 = { note: number; prox: number; sujets: { mot: string; v: number; ou: string; terme: string; juge?: string }[] };
/** detailA2 : détail de chaque note (mesures et réglage) ; plancher : note minimale gardée (présélection d'Opus, plus large). */
export type OptionsA2 = Options & { detailA2?: Map<string, DetailA2>; plancher?: number; memoA2?: MemoA2 };
/** Mémoire partagée par les deux classerA2 d'un même tri (trierAvec) : mêmes données, même profil, mêmes sujets et options,
 *  seul le plancher change. */
export type MemoA2 = { ev: Map<object, unknown>; nombres?: Map<string, number>; general?: Map<string, boolean> };
export function classerA2(d: Donnees, p: Profil, sujets0: Sujet[], opts: OptionsA2 = {}, generalConnu?: Map<string, boolean>, nombresConnus?: Map<string, number>): Trie[] {
  const sujetsTous = sujets0.map(s => avecTraductions(d, s));
  const vecDe = new Map(sujetsTous.map((s, i) => [s, sujets0[i].vec]));
  const sujets = sujetsTous.filter(s => !s.domaine), domaines = sujetsTous.filter(s => s.domaine);
  const format: Format = opts.format ?? ((p as any).format as Format) ?? 'les_deux';
  const eviter = p.eviter.map(normaliser);
  const depart = p.depart_lat != null && p.depart_lon != null ? { lat: p.depart_lat, lon: p.depart_lon } : null;
  const ajd = aujourdhui();
  const nombres = nombresConnus ?? opts.memoA2?.nombres ?? new Map(sujetsTous.map(s => [s.mot, nombreDe(d, s)]));
  const general = generalConnu ?? (nombresConnus ? undefined : opts.memoA2?.general) ?? new Map(sujetsTous.map(s => [s.mot, (nombres.get(s.mot) ?? 0) > seuilGeneral(d)]));
  if (opts.memoA2 && !nombresConnus && !generalConnu) { opts.memoA2.nombres = nombres; opts.memoA2.general = general; }
  const lues = new Set(['fr', 'en', p.langue]);
  const siens = new Map<string, Sujet>(); for (const s of sujets) for (const k of s.affichage.keys()) if (!siens.has(k)) siens.set(k, s);
  const famillesPerso = new Set(sujets.flatMap(s => s.familles ?? []));
  const parPontVu = new Map<string, number>();
  const ctxJuge = contexteDisciplines(p.discipline);
  const scProfil = sousChampsProfil(p.discipline);
  const rapLabo = rapprocheur(p.labos);
  // P9-04 : une fonction par structure, pour nommer celle qui organise (« De ton laboratoire : LARHRA »).
  const rapParLabo = (p.labos ?? []).map(l => ({ nom: l.sigle || l.libelle, rap: rapprocheur([l]), org: rapprocheur([l], { organise: true }) })).filter(x => x.rap);
  const N = d.prep.length || 1;
  const repli = new Map<Sujet, Map<string, Jugement>[]>();
  const jugementDe = (s: Sujet, id: string): Jugement | undefined => {
    if (!d.jugements) return undefined;
    let l = repli.get(s);
    if (!l) { l = (opts.jugementsExacts ? [cleJugement(s, ctxJuge)] : clesDeRepli(d.jugements, s, ctxJuge)).map(k => d.jugements!.get(k)).filter((x): x is Map<string, Jugement> => !!x); repli.set(s, l); }
    for (const m of l) { const x = m.get(id); if (x) return x; }
    return undefined;
  };
  const plancher = opts.plancher ?? A2.cote;
  const limite = limiteExceptionnelle(p);

  /** Force d'un sujet pour un événement, et l'indice qui la porte. */
  const forceSujet = (s: Sujet, x: Donnees['prep'][number], prox: number): IndiceA2 | null => {
    const { champs } = x;
    const indices: IndiceA2[] = [];
    // Mots.
    let m = correspond(s, champs);
    if (!m && s.prochesTraduits) {
      const tr = procheTraduitDansTitre(s, champs);
      if (tr && champs.etiquettes.trim() && sujets.some(y => confirme(y, champs))) m = { ou: 'titre', terme: tr, partiel: false, proche: true };
    }
    const vec = vecDe.get(s), sim = similarite(vec, x);
    const rang = vec && sim != null ? rangSens(d, vec, sim) / N : null;
    let enEntier = false;
    // Un terme proche qui est un des domaines déclarés n'est pas ce sujet (« histoire environnementale », domaine de P8,
    // faisait passer cinq séances d'histoire environnementale islamique pour de l'« histoire animale »).
    if (m && !(m.proche && ((siens.get(normaliser(m.terme)) ?? s) !== s || domaines.some(dm => normaliser(dm.mot) === normaliser(m!.terme))))) {
      // D4 (tests C1, 14/12/2026) : « autophagie » en entier dans le titre d'une soutenance, pour le sujet « Autophagy », restait
      // « À côté » (0,8). Le sujet écrit en entier dans le titre par lui-même ou par une de ses traductions (équivalents stricts,
      // jamais un terme proche) compte en entier.
      enEntier = m.ou === 'titre' && !m.partiel && !m.proche && (normaliser(m.terme) === normaliser(s.mot) || s.affichage.has(normaliser(m.terme)));
      let v = m.ou === 'titre' ? (enEntier ? 1 : m.partiel ? 0.5 : 0.8) : m.ou === 'resume' ? 0.45 : (confirme(s, champs) ? 0.4 : 0.2);
      if (m.proche) v *= 0.6;
      if (general.get(s.mot)) v *= 0.5;
      // Indice faible que le sens ne confirme pas (homonyme, mot-clé de rubrique) : très affaibli.
      const faible = !enEntier && (m.ou !== 'titre' || m.partiel);
      if (faible && !m.proche && rang != null && rang > SENS.veto) v *= 0.3;
      // Mot seul ou ambigu : seulement dans une discipline proche.
      const unMot = (s.termes[0]?.porteurs.length ?? 0) < 2;
      // Des mots épars du sujet (« animal » sans « droit ») valent comme un mot seul (mesuré sur P10 : anthropologie
      // multispécifique, iconographie allemande des « Tiere » pour un juriste de l'animal).
      const ambigu = unMot || m.partiel || motAmbigu(normaliser(m.terme));
      if (ambigu && prox < PALIERS.champ && !(enEntier && !unMot)) v = 0;
      if (v > 0) indices.push({ v, ou: m.ou, terme: m.terme, proche: m.proche });
    }
    // D2 (tests C1, 14/12/2026) : la recherche libre trouvait « Penser le maritime » ou MARHIS par les étiquettes tirées du
    // contenu (« histoire maritime »), que le tri n'acceptait jamais. Le sujet écrit en entier dans les étiquettes (une
    // expression, ou un mot long, précis et non ambigu : confirmeExact) vaut un indice moyen ; un mot seul, seulement dans
    // une discipline proche.
    if (!m) {
      const t = etiquetteExacte(s, champs);
      if (t) {
        let v = 0.55;
        if (general.get(s.mot)) v *= 0.5;
        if (t.porteurs.length < 2 && prox < PALIERS.champ) v = 0;
        if (v > 0) indices.push({ v, ou: 'etiquettes', terme: s.affichage.get(t.n) ?? t.n });
      }
    }
    // Jugement mis en commun.
    const jg = jugementDe(s, x.e.id);
    if (jg && jg.v !== 'H') indices.push({ v: jg.v === 'P' ? 0.85 : 0.45, ou: 'juge', terme: '', jg });
    // Sens : rang de l'événement parmi tout l'agenda pour ce sujet ; sans mot commun, plafonné tant que les étiquettes tirées
    // du contenu ne nomment pas le sujet (trois faux amis pour un vrai voisin mesurés le 01/12).
    // Mesuré sur P5 et P10 (droit) : sans confirmation, les 3 % les plus proches de « droit animal » sont simplement des
    // séminaires de droit ; le sens seul n'y vaut qu'un appui (0,15), jamais une entrée.
    if (rang != null && sim != null) {
      const v = rang < 0.004 ? 0.55 : rang < SENS.entreeRang ? 0.4 : rang < 0.03 ? 0.25 : rang < 0.06 ? 0.12 : 0;
      // D2 (tests C1) : « commerce maritime » et « Penser le maritime » (rang 0,04 % pour ce sujet, « maritime » dans le titre)
      // restaient à 0,15. Parmi les 0,4 % les plus proches de tout l'agenda, un mot fort du sujet présent dans le texte de
      // l'événement suffit à confirmer le sens : il vaut une entrée « À côté », jamais « Au cœur ».
      const fortPartage = rang < 0.004 && motFortPartage(d, s, champs);
      if (v > 0) indices.push({ v: confirmeExact(s, champs) ? v : fortPartage ? Math.max(Math.min(v, 0.4), 0.4) : Math.min(v, 0.15), ou: 'sens', terme: '' });
    }
    if (!indices.length) return null;
    indices.sort((a, b) => b.v - a.v);
    let v = indices[0].v + A2.accord * indices.slice(1).filter(i => i.v >= 0.3).length;
    if (jg?.v === 'H') v *= enEntier ? 0.75 : 0.35;
    return { ...indices[0], v: Math.min(1.2, v), jg: jg ?? indices[0].jg };
  };

  const resultat: Trie[] = [], candidatsRelais: Trie[] = [], parDomaine: Trie[] = [];
  // 21/12/2026 (lenteur, premier tri) : la partie qui ne dépend pas du plancher (motifs, personnes suivies, proximité de
  // discipline, force de chaque sujet, familles, domaines) est gardée par événement dans opts.memoA2 : trierAvec appelle
  // classerA2 deux fois sur les mêmes données (plancher normal, puis 0,1 pour le classement par Opus), et le second appel la
  // recalculait en entier (0,3 à 0,6 s mesurés en production). Mêmes valeurs : rien ici ne lit le plancher ni parPontVu.
  type PreA2 = { motifs: Motif[]; suiviesIci: string[]; prox: number; forces: { k: number; i: IndiceA2 }[]; raisonsDom: Raison[]; appuiDomaine: number; domaineFranc: boolean };
  const preA2 = (x: Donnees['prep'][number]): PreA2 | null => {
    const { e, champs } = x;
    const motifs: Motif[] = [];
    if (!p.types.includes(e.type)) motifs.push('type');
    if (horsFormat(e, format)) motifs.push('format');
    if (opts.gratuit && e.gratuit === false) motifs.push('gratuit');
    if ((d.avis.get(e.id) ?? null) === 'pas_pour_moi' && !opts.avecEcartes) motifs.push('ecarte');
    // P8-04 (passe 8) : une carte disait « Agnès van Zanten, que tu suis » (nommée dans le résumé) et sa pastille restait à
    // 0 : une personne suivie nommée dans le titre ou le résumé compte comme dans les intervenants, partout pareil.
    const suiviesIci = p.suivies.filter(nm => personneDans(e, nm, true));
    // P9-02 (passe 9, 03/12/2026) : le site promet que les personnes suivies passent avant tout ; leur intervention n'est plus
    // retirée par un type décoché, le format ou « sans les payants » (seul « Masquer » la retire). Hors du trajet, elle va
    // dans « Loin mais au cœur » ou les lointains, comme avant.
    if (suiviesIci.length) for (const m of ['type', 'format', 'gratuit'] as Motif[]) { const k = motifs.indexOf(m); if (k >= 0) motifs.splice(k, 1); }
    if (motifs.length && !opts.relache) return null;
    const tout = `${champs.titre} ${champs.resume} ${champs.mots_cles}`;
    if (!suiviesIci.length && eviter.some(m => dans(tout, m))) return null;
    if (p.evitees.some(nm => personneDans(e, nm, true))) return null;

    const prox = scProfil.length ? proximiteEntre(scProfil, sousChampsEvenement(e)) : 1;
    const raisonsDom: Raison[] = [];
    const forces: { s: Sujet; i: IndiceA2 }[] = [];
    for (const s of sujets) { const i = forceSujet(s, x, prox); if (i && i.v >= 0.12) forces.push({ s, i }); }
    // Famille d'un sujet (études animales, histoire rurale) : une fois par famille, au nom du sujet le plus propre à la
    // famille qui n'a rien trouvé lui-même.
    if (famillesPerso.size) {
      const fam = famillesDe(e, champs);
      const vues = new Set(forces.flatMap(f => f.s.familles ?? []));
      for (const s of [...sujets].sort((a, b) => (a.familles?.length ?? 9) - (b.familles?.length ?? 9))) {
        const f = (s.familles ?? []).find(y => fam.has(y) && !vues.has(y));
        if (!f || forces.some(y => y.s === s)) continue;
        vues.add(f);
        const h = fam.get(f)!;
        const n = sujets.filter(y => y.familles?.includes(f)).length;
        let v = h.fort && h.ou === 'titre' ? 0.55 + 0.05 * Math.min(3, n - 1) : h.fort ? 0.4 : 0.15;
        if (prox < PALIERS.champ && !(h.fort && h.ou === 'titre')) v *= 0.5;
        forces.push({ s, i: { v, ou: h.ou as IndiceA2['ou'], terme: h.terme, proche: true } });
      }
    }
    forces.sort((a, b) => b.i.v - a.i.v);
    // Domaines déclarés trouvés dans l'événement (titre, mots-clés confirmés, jugement) : un petit appui, jamais seul.
    let appuiDomaine = 0, domaineFranc = false;
    for (const s of domaines) {
      const jg = jugementDe(s, e.id), m = correspond(s, champs);
      // D3 (tests C1) : le domaine écrit en entier dans les étiquettes tirées du contenu (« biologie cellulaire » sur les
      // séminaires du LBMC) compte comme un mot-clé de source confirmé.
      const et = !jg && !m ? etiquetteExacte(s, champs) : null;
      const v = jg ? (jg.v === 'P' ? 1 : jg.v === 'V' ? 0.5 : 0) : m ? (m.ou === 'titre' ? 1 : m.ou === 'mots_cles' && confirme(s, champs) ? 0.7 : 0.4) : et ? 0.7 : 0;
      // Domaine trouvé franchement (seul cas où il peut faire entrer un événement à lui seul) : en entier dans le titre ou
      // dans un mot-clé de source confirmé, dans les étiquettes, ou jugé pertinent.
      if (jg ? jg.v === 'P' : m ? !m.partiel && (m.ou === 'titre' || (m.ou === 'mots_cles' && confirme(s, champs))) : !!et) domaineFranc = true;
      if (v > 0) { appuiDomaine = Math.max(appuiDomaine, v); raisonsDom.push({ genre: 'mot', libelle: s.mot, terme: m?.terme ?? (et ? s.affichage.get(et.n) ?? et.n : ''), ou: jg ? 'juge' : m ? m.ou : 'etiquettes', domaine: true, ...(jg ? { juge: jg.r, juge_en: jg.re, ...(jg.v !== 'H' ? { jv: jg.v as 'P' | 'V' } : {}) } : {}) }); }
    }
    return { motifs, suiviesIci, prox, forces: forces.map(f => ({ k: sujets.indexOf(f.s), i: f.i })), raisonsDom, appuiDomaine, domaineFranc };
  };
  for (const x of d.prep) {
    const { e, champs } = x;
    const memo = opts.memoA2?.ev as Map<object, PreA2 | null> | undefined;
    let pre = memo?.get(x);
    if (pre === undefined) { pre = preA2(x); memo?.set(x, pre); }
    if (!pre) continue;
    const motifs = [...pre.motifs];
    const valeurAvis = d.avis.get(e.id) ?? null;
    const { suiviesIci, prox, appuiDomaine, domaineFranc } = pre;
    const raisons: Raison[] = [...suiviesIci.map(nm => ({ genre: 'personne' as const, libelle: nm })), ...pre.raisonsDom.map(r => ({ ...r }))];
    const forces = pre.forces.map(f => ({ s: sujets[f.k], i: f.i }));
    // La proximité tirée des étiquettes est bruitée pour un événement seul (fiable en agrégé : ETAT-DE-L-ART.md) ; un sujet
    // que le jugement IA, qui connaît les disciplines déclarées, dit pertinent ne descend pas sous le palier « connexe ».
    const proxDe = (f: { i: IndiceA2 }) => f.i.jg?.v === 'P' ? Math.max(prox, PALIERS.connexe) : prox;
    for (const f of forces) f.i = { ...f.i, v: f.i.v * proxDe(f) / (prox || 1) };
    forces.sort((a, b) => b.i.v - a.i.v);
    const meilleur = forces[0]?.i.v ?? 0;
    // Un sujet que seul le sens rapproche ne compte pas comme un intérêt croisé de plus : les sujets d'une même discipline
    // sont tous proches par le sens d'un même événement (mesuré sur P5, droit privé : six sujets à 0,3 chacun faisaient
    // entrer n'importe quel séminaire de droit dans « Au cœur »).
    const autres = forces.slice(1).filter(f => f.i.ou !== 'sens').reduce((a, f) => a + f.i.v, 0);
    let note = prox * (meilleur + A2.beta * autres + (meilleur > 0 ? A2.betaDomaine * appuiDomaine : 0));
    const deSonLabo = !!rapLabo && rapLabo(e) === 'labo';
    if (deSonLabo && meilleur > 0) note *= A2.labo;
    const personne = suiviesIci.length > 0;
    if (personne) note = Math.max(note, 1.2);
    // P9-04 : un événement de son laboratoire entre, même sans aucun de ses sujets, dans sa propre rubrique (rubriquesListe).
    // D6 (tests C1, 14/12/2026) : une doctorante qui indique l'UJM voyait toute l'université (dauphins, flamenco, hébreu
    // biblique) prendre 7 de ses 10 premières places. Sans aucun de ses sujets, un événement de sa structure n'entre que s'il
    // est d'une discipline voisine de la sienne : connexe pour un laboratoire, même champ pour un établissement ou un organisme
    // (une université couvre toutes les disciplines). Sans discipline déclarée, seul un laboratoire fait entrer.
        if (deSonLabo) {
      const x0 = rapParLabo.find(x => x.org?.(e) === 'labo') ?? rapParLabo.find(x => x.rap!(e) === 'labo');
      const nomLabo = x0?.nom ?? p.labos![0].libelle;
      const struct = (p.labos ?? []).find(l => (l.sigle || l.libelle) === nomLabo) ?? p.labos![0];
      const large = struct?.genre === 'etab' || struct?.genre === 'organisme';
      const voisinDisc = scProfil.length ? prox >= (large ? PALIERS.champ : PALIERS.connexe) || appuiDomaine > 0 : !large;
      if (meilleur > 0 || voisinDisc) {
        // E5 : rapproché seulement par un intervenant ou le résumé, l'événement n'est pas dit « organisé par » sa structure.
        const organise = x0?.org?.(e) === 'labo';
        raisons.push({ genre: 'labo', libelle: nomLabo, ...(organise ? {} : { mention: true }) });
        if (note < plancher) note = plancher;
      }
    }
    // D3 (tests C1) : « aucun dans ton domaine » pour un historien moderniste, une biologiste cellulaire et un économiste, alors
    // que des événements portaient ces mots. Le domaine déclaré, trouvé franchement (titre, mot-clé de source confirmé,
    // étiquettes, jugement pertinent) dans un événement de sa discipline, le fait entrer seul « À côté de tes sujets », sous
    // l'intertitre du domaine, après les voisins de ses sujets ; 30 au plus (les plus proches dans le temps), dans le trajet.
    let parDomaineSeul = false;
    if (note < plancher && meilleur === 0 && !suiviesIci.length && domaineFranc && prox >= PALIERS.champ) { note = plancher; parDomaineSeul = true; }
    const raisonsSujets: Raison[] = [];
    for (const f of forces) {
      if (f.i.v < 0.2 && raisonsSujets.length) continue;
      raisonsSujets.push({ genre: 'mot', libelle: f.s.mot, terme: f.i.terme, ou: f.i.ou, ...(f.i.proche ? { proche: true } : {}), ...(f.i.jg && f.i.ou === 'juge' ? { juge: f.i.jg.r, juge_en: f.i.jg.re, jv: f.i.jg.v as 'P' | 'V' } : f.i.jg ? { juge: f.i.jg.r, juge_en: f.i.jg.re } : {}),
        ...(f.i.v * prox < A2.coeur ? { voisin: true } : {}) });
    }
    // Personnes suivies, puis sujets (le plus fort en tête), puis domaines.
    raisons.splice(suiviesIci.length, 0, ...raisonsSujets);
    let parPont = false;
    if (note < plancher && p.curiosite > 0) {
      const pt = pontDans(d, champs, sujets, famillesPerso.size ? famillesDe(e, champs) : null);
      const n = pt ? parPontVu.get(pt.equivalent) ?? 0 : 0;
      if (pt && n < 3) { parPontVu.set(pt.equivalent, n + 1); raisons.splice(0, raisons.length, { genre: 'pont', libelle: pt.equivalent, source: pt.mot_source, discipline: pt.discipline }); note = A2.cote; parPont = true; }
    }
    if (note < plancher || (!parDomaineSeul && !raisons.some(r => r.genre !== 'mot' || !r.domaine))) continue;
    opts.detailA2?.set(e.id, { note: +note.toFixed(3), prox, sujets: forces.map(f => ({ mot: f.s.mot, v: +f.i.v.toFixed(2), ou: f.i.ou, terme: f.i.terme, ...(f.i.jg ? { juge: f.i.jg.v } : {}) })) });

    const { minutes, minutesMax, avion } = trajetDe(d, p, e, depart);
    const voisin = !personne && !parPont && note < A2.coeur;
    const tresPertinent = personne || note >= A2.tres;
    let zone: Zone, exceptionnel = false;
    const langueEtrangere = !!e.langue && !lues.has(e.langue);
    const visioLointaine = !e.en_ligne && e.visio === true && (minutes == null || !dansTrajet(minutesMax ?? minutes, p.temps_max_min));
    // D3 (tests C1) : une entrée par le seul domaine se tient sur place, dans le trajet habituel, et porte un vrai titre (des
    // visios lointaines « TBA » ou en japonais entraient pour « Économie »).
    if (parDomaineSeul && (e.en_ligne || minutes == null || !dansTrajet(minutesMax ?? minutes, p.temps_max_min) || porteursDe(normaliser(e.titre)).length < 2)) continue;
    // D2 (tests C1) : un voisin en ligne dans une langue que la personne ne lit pas (symposium en japonais pour « marché du
    // carbone ») ne vaut pas sa place dans la liste.
    if (langueEtrangere && voisin && e.en_ligne && format !== 'visio') continue;
    if (langueEtrangere && visioLointaine && !tresPertinent && format !== 'visio') zone = 'loin';
    else if (e.en_ligne || (format !== 'sur_place' && e.visio === true)) zone = parPont ? 'ailleurs' : 'proche';
    else if (minutes == null && horsEuropeSansLieu(e)) { if (!voisin) zone = 'loin'; else if (opts.relache || plancher < A2.cote) { zone = 'loin'; if (opts.relache) motifs.push('trajet'); } else continue; }
    else if (minutes == null) zone = 'sans_lieu';
    else if (dansTrajet(minutesMax ?? minutes, p.temps_max_min)) zone = parPont ? 'ailleurs' : 'proche';
    else if (dansExceptionnel(minutesMax ?? minutes, p.temps_exception_min)) { zone = tresPertinent && !avion ? 'proche' : 'loin'; exceptionnel = true; }
    else if (!voisin) zone = 'loin';
    else if (opts.relache || plancher < A2.cote) { zone = 'loin'; if (opts.relache) motifs.push('trajet'); }
    else continue;
    const prochaine = e.seances.find(s => s >= ajd) ?? e.date_debut;
    // E4 : montré d'office au-delà du trajet seulement dans la limite exceptionnelle ; un appel, à toute distance.
    const tLoin = minutesMax ?? minutes;
    // D4 : au-delà du trajet exceptionnel, un lointain d'un seul jour dont on ne rentre pas le soir même n'est plus montré d'office.
    const sansRetour = zone === 'loin' && tLoin != null && !dansExceptionnel(tLoin, limite) && !retourPossible(d.trains, p.transport, e, tLoin, avion);
    // P3 (d) : au cœur avec force (note très pertinente), sur une journée ou plus, vaut le déplacement sans retour le soir.
    const coeur = zone === 'loin' && !voisin && !parPont && note >= A2.coeur && (estEcheance(e)
      || (!avion && !sansRetour && tLoin != null && tLoin <= toleranceLointains(limite))
      || (ordreP3Actif() && note >= A2.tres && journeeOuPlus(e) && !avion && tLoin != null && tLoin <= 2 * limite));
    resultat.push({ ...e, score: +(note * 5).toFixed(2), raisons, minutes, minutesMax, ...(avion ? { avion } : {}), ...(sansRetour ? { sansRetour } : {}), zone, exceptionnel, cercle: cercle(e.pays), avis: valeurAvis, prochaine,
      ...(opts.relache ? { motifs } : {}), ...(voisin ? { voisin } : {}), ...(coeur ? { coeur } : {}) });
    if (zone === 'loin' && exceptionnel && !avion && !parPont && !voisin) candidatsRelais.push(resultat[resultat.length - 1]);
    if (parDomaineSeul) parDomaine.push(resultat[resultat.length - 1]);
  }
  // D3 : 30 entrées par le seul domaine au plus, les plus proches dans le temps (un domaine large, « droit public », en
  // trouverait des centaines).
  if (parDomaine.length > DOMAINE_SEUL_MAX) {
    const garder = new Set(parDomaine.sort((a, b) => a.prochaine.localeCompare(b.prochaine)).slice(0, DOMAINE_SEUL_MAX));
    const trop = new Set(parDomaine.filter(r => !garder.has(r)));
    resultat.splice(0, resultat.length, ...resultat.filter(r => !trop.has(r)));
  }
  return finaliser(resultat, candidatsRelais, p, opts);
}


/** Un sujet qui correspond à plus de 12 % des événements est trop général. */
const seuilGeneral = (d: Donnees) => Math.max(6, d.prep.length * 0.12);
/** Nombre d'événements de l'agenda qu'un sujet trouve (même correspondance que la liste). */
const nombreDe = (d: Donnees, s: Sujet) => d.prep.filter(x => correspond(s, x.champs)).length;
/** Passe 3 (P3-09) : nombre d'événements à venir qui contiennent un terme (écran des ponts : on ne propose que des ponts
 *  qui mènent quelque part, les plus fournis d'abord). Gardé en mémoire pour la journée. */
const nombreTermeMemo = new Map<string, { jour: string; n: number }>();
const textesBruts = new WeakMap<object, string>();
const texteBrut = (x: Donnees['prep'][number]) => { let t = textesBruts.get(x); if (t == null) { t = ` ${x.champs.titre} ${x.champs.resume} ${x.champs.mots_cles} `; textesBruts.set(x, t); } return t; };
export async function nombresPourTermes(c: pg.PoolClient, termes: string[]) {
  const s_ = E();
  if (!s_.cacheEv || s_.cacheEv.jour !== aujourdhui()) await rechargerEvenements(c);
  const jour = aujourdhui(), res = new Map<string, number>();
  for (const t of termes) {
    const k = normaliser(t), m = nombreTermeMemo.get(k);
    if (m && m.jour === jour) { res.set(t, m.n); continue; }
    // P9-06 (passe 9, 03/12/2026) : réglages à 42 s en production sur une instance neuve, dont 23 s ici (chaque terme des
    // ponts relisait les 10 700 événements avec la correspondance complète). Un événement qui ne contient le début de la
    // racine d'aucun mot porteur du terme ne peut pas correspondre : il est écarté par une simple recherche de texte.
    const s = construireSujet(t);
    const debuts = [...new Set(s.termes.flatMap(x => x.porteurs).map(m => racine(m).slice(0, 4)).filter(m => m.length >= 3))];
    const cand = debuts.length ? s_.cacheEv!.prep.filter(x => { const tx = texteBrut(x); return debuts.some(b => tx.includes(' ' + b)); }) : s_.cacheEv!.prep;
    const n = nombreDe({ prep: cand } as Donnees, s);
    if (nombreTermeMemo.size > 5000) nombreTermeMemo.clear();
    nombreTermeMemo.set(k, { jour, n }); res.set(t, n);
  }
  return res;
}
const estGeneral = (d: Donnees, s: Sujet) => nombreDe(d, s) > seuilGeneral(d);
/** E11 (passe à l'aveugle C2, 15/12/2026) : « J'ai coché justice environnementale (9 à venir), mais sa pastille affiche 0 dans
 *  l'agenda, alors qu'une journée sur la justice environnementale y figure » (Z1). Un pont ne donnait sa raison qu'aux
 *  événements entrés par lui seul ; ceux déjà dans la liste par un sujet (4 sur 8 mesurés pour Z1) ne la portaient pas, et
 *  la pastille du pont, qui compte les fiches qui la portent, restait à 0. Les ponts cochés dont l'équivalent figure dans le
 *  titre, le résumé ou les mots-clés de l'événement (même test que pontDans), pour les ajouter en raison secondaire. */
const champsParId = new WeakMap<Donnees['prep'], Map<string, Champs>>();
export function pontsDuTexte(d: Donnees, id: string): Pont[] {
  if (!d.ponts.length) return [];
  let m = champsParId.get(d.prep);
  if (!m) { m = new Map(d.prep.map(x => [x.e.id, x.champs])); champsParId.set(d.prep, m); }
  const ch = m.get(id);
  if (!ch) return [];
  const vus = new Set<string>();
  return d.ponts.filter(pt => { const t = normaliserCourt(pt.equivalent); const k = normaliser(pt.equivalent);
    return !vus.has(k) && (dans(ch.titre, t) || dans(ch.resume, t) || dans(ch.mots_cles, t)) && !!vus.add(k); });
}
/** Le premier pont gardé dont l'équivalent figure dans le titre, le résumé ou les mots-clés.
 *  Tests à l'aveugle T9 (01/12/2026) : l'équivalent seul ne suffit plus quand on connaît les sujets de la personne ; il faut
 *  un second indice qui rattache l'événement à ses sujets : la famille d'un de ses sujets (« animaux », « espèces »), ou un
 *  mot rare de ses sujets (présent dans moins de 1 % des événements : « interspécifiques », « faune », pas « nature »). */
function pontDans(d: Donnees, ch: Champs, sujets?: Sujet[], fam?: Map<string, unknown> | null) {
  for (const pt of d.ponts) {
    const t = normaliserCourt(pt.equivalent);
    if (!(dans(ch.titre, t) || dans(ch.resume, t) || dans(ch.mots_cles, t))) continue;
    if (!sujets?.length) return pt;
    if (fam && sujets.some(s => (s.familles ?? []).some(f => fam.has(f)))) return pt;
    const rares = motsRares(d, sujets, t);
    if ([...rares].some(r => ch.tout.has(r))) return pt;
  }
  return null;
}
let freqCache: { prep: Donnees['prep']; f: Map<string, number> } | null = null;
const PAS_INDICES = new Set(['milieu', 'milieux', 'vers', 'versus', 'monde', 'mondes', 'vivant', 'vivants', 'societe', 'societes', 'society']);
/** Racines des mots porteurs des sujets (et de leurs équivalents) présentes dans moins de 1 % des événements, hors mots
 *  de l'équivalent du pont lui-même. */
/** Nombre d'événements dont les champs contiennent chaque racine (motsRares ; aussi calculé au build, etat-prepare.ts). */
export function frequencesRacines(prep: Donnees['prep']) {
  const f = new Map<string, number>();
  for (const { champs } of prep) for (const r of champs.tout) f.set(r, (f.get(r) ?? 0) + 1);
  return f;
}
function motsRares(d: Donnees, sujets: Sujet[], equivalent: string) {
  if (!freqCache || freqCache.prep !== d.prep) freqCache = { prep: d.prep, f: frequencesRacines(d.prep) };
  // Ni les mots de l'équivalent ni leurs cousins (« ecology » pour « écologie politique », « environment » pour « histoire
  // environnementale »), ni les mots qui qualifient sans porter le sujet (« nature », « milieu »).
  const eq = equivalent.split(' ').filter(m => m.length > 3);
  const cousin = (r: string) => eq.some(m => m.slice(0, 5) === r.slice(0, 5));
  const seuil = Math.max(5, d.prep.length * 0.004);
  const res = new Set<string>();
  for (const s of sujets) if (!s.domaine) for (const t of s.termes) for (const m of t.forts) {
    const r = racine(m);
    if (r.length > 3 && !cousin(r) && !QUALIFIEURS_VOISINS.has(m) && !PAS_INDICES.has(m) && (freqCache.f.get(r) ?? 0) < seuil) res.add(r);
  }
  return res;
}

/** Le domaine (une ou plusieurs disciplines) entre dans le tri comme un sujet léger, sauf s'il est déjà un sujet.
 *  R16 (30/11/2026) : seule construction, reprise par l'agenda, les compteurs des réglages, le compteur en direct et les
 *  termes voisins ; avant, les compteurs l'oubliaient et annonçaient moins que ce que l'agenda montrait. */
export function domainesDe(disciplines: string | string[], dejaMots: string[]): Sujet[] {
  const liste = Array.isArray(disciplines) ? disciplines.map(String) : String(disciplines || '').split(/\s*;\s*|\n/);
  const deja = new Set(dejaMots.map(normaliser));
  const res: Sujet[] = [];
  for (const x of liste.map(x => x.trim())) {
    const n = normaliser(x);
    if (x.length <= 2 || deja.has(n)) continue;
    deja.add(n);
    res.push(memoSujet(JSON.stringify(['domaine', x]), () => ({ ...construireSujet(x), domaine: true })));
  }
  return res;
}

/** Les sujets enregistrés de la personne et ses domaines, tels que le tri les emploie. */
export async function sujetsDuTri(c: pg.PoolClient, p: Profil) {
  const sujets = await sujetsDe(c, p.user_id);
  const domaines = domainesDe(p.discipline, sujets.map(s => s.mot));
  await chargerEmpreintesSujets(c, [...sujets, ...domaines]);
  return { sujets, domaines };
}

/** R43 (30/11/2026) : `d` déjà chargé (recherche faite sur la même page) évite de relire une seconde fois avis et ponts.
 *  info : reçoit l'état du classement par Opus de ce profil (la page en tire la mention « mise à jour en cours »). */
export async function trier(c: pg.PoolClient, p: Profil, opts: Options = {}, d?: Donnees, info?: { classement?: EtatClassement; sujets?: Sujet[] }) {
  const donnees = d ?? await chargerDonnees(c, p);
  const { sujets, domaines } = await sujetsDuTri(c, p);
  marquer('sujets');
  // C2 (E2, 15/12/2026) : la recherche de la page reprend les sujets du tri (expansions, empreintes), sans les relire.
  if (info) info.sujets = [...sujets, ...domaines];
  return trierAvec(c, p, [...sujets, ...domaines], opts, donnees, info);
}
/** Le tri de la page (A2 puis classement par Opus) sur des sujets donnés : ceux de la base (trier) ou ceux en cours de saisie
 *  (compteurs de l'accueil et des réglages, D8). */
export async function trierAvec(c: pg.PoolClient, p: Profil, tous: Sujet[], opts: Options, donnees: Donnees, info?: { classement?: EtatClassement }) {
  const memoA2: MemoA2 = { ev: new Map() };
  const classes = classer(donnees, p, tous, { ...opts, memoA2 });
  marquer('a2');
  // Classement par Opus (037) posé sur A2. CLASSEMENT=off sur Vercel l'ignore.
  // P7-01 (passe 7, 02/12/2026) : un classement fait sur un profil modifié depuis n'est plus jeté (la page revenait au tri
  // A2 complet, 23 puis 53 puis 23 événements) : il reste affiché, marqué périmé, jusqu'au classement suivant.
  if (!triA2Actif() || opts.relache || process.env.CLASSEMENT === 'off') return classes;
  // E9 (passe à l'aveugle C2, 15/12/2026) : « passer de 2 h à 3 h affiche 2 de moins qu'avec 2 h » (Z3), 1 h 36 puis 2 h 32
  // (mesuré sur Z6). Le compteur en direct du trajet jugeait le classement périmé dès que la durée changeait, et un classement
  // périmé ne garde que ses choix déjà retenus par les règles (P9-03, pensé pour un sujet retiré) : agrandir le trajet
  // retirait ainsi les choix d'Opus que les règles seules n'auraient pas pris. Quand seul le trajet diffère du profil
  // enregistré (sujets, personnes, domaine, laboratoire identiques), le classement reste valable et ses choix sont rangés
  // selon le nouveau trajet (au-delà, dans « Loin mais au cœur de tes sujets »).
  const cl0 = await lireClassement(c, p);
  // F5 (C3) : quel que soit le trajet enregistré au moment du calcul (les réglages s'enregistrent à chaque clic).
  const cl = cl0?.perime && opts.classementDe ? { ...cl0, perime: !(await import('./classement')).classementAJourHorsTrajet(opts.classementDe, cl0.empreinte) } : cl0;
  if (info) info.classement = cl ? { perime: cl.perime, cree_le: cl.cree_le, empreinte: cl.empreinte, demande: cl.demande } : { perime: false, cree_le: null, empreinte: null, demande: cl === null ? await lireDemande(c, p) : null };
  marquer('cl');
  if (!cl) return classes;
  const { appliquerClassement } = await import('./classement');
  const parId = new Map(donnees.prep.map(x => [x.e.id, x.e]));
  // 03/12/2026 (Nathan : « sans les payants » laissait un colloque payant choisi par Opus) : un choix d'Opus qu'A2 a écarté
  // pour un filtre était reconstruit tel quel, sans filtre. Il passe désormais par les mêmes filtres que la liste.
  const format: Format = opts.format ?? ((p as any).format as Format) ?? 'les_deux';
  const filtre = (e: any) => !p.types.includes(e.type) || horsFormat(e, format) || (opts.gratuit && e.gratuit === false)
    || (!opts.avecEcartes && donnees.avis.get(e.id) === 'pas_pour_moi');
  const res = appliquerClassement(classes, classerA2(donnees, p, tous, { ...opts, plancher: 0.1, memoA2 }), cl, id => { const e = parId.get(id); return e && !filtre(e) ? trieBrut(donnees, p, e) : null; }, limiteRetour(p), limiteExceptionnelle(p));
  // K5 (28/12/2026, décision de Nathan, option c) : « Guardians of Cellular Health », premier choix au cœur d'Opus, restait
  // replié derrière « Afficher aussi les 6 autres événements à plus de 2 h » (Zürich à 4 h 45, Z3 en C4). La tolérance des
  // lointains ne change pas (l'élargir ramenait Caen chez Z1, Ferrare chez Z5) : seul le premier choix « au cœur » resté
  // au-delà est montré d'office, en tête de la section, et compté comme tel partout (loinAuCoeur). Jamais un appel (il va
  // dans « À préparer »), jamais en avion.
  const vedette = res.filter(e => e.zone === 'loin' && !e.coeur && !estEcheance(e) && !e.avion && !e.nonRetenu && e.choix?.bande === 'coeur')
    .sort((a, b) => a.choix!.rang - b.choix!.rang)[0];
  if (vedette) { const i = res.indexOf(vedette); res[i] = { ...vedette, coeur: true, vedetteLoin: true }; }
  // P9-04 (passe 9, P4) : « événement rattaché à ton établissement » sur un colloque de l'ENS de Lyon, alors que son
  // laboratoire est à l'UCA. Une ligne du classement qui parle de son laboratoire ou de son établissement n'est gardée que si
  // l'événement est vraiment rattaché à l'une de ses structures ; sinon ce membre de phrase est retiré.
  // E5 (C2) : seule une structure qui organise ou accueille l'événement peut être nommée dans la ligne du classement.
  const rap = rapprocheur((p as any).labos, { organise: true });
  // LOG01 : le classement par Opus peut ajouter ou retirer des événements de laboratoire : plafond reposé sur la liste finale.
  return marquerLaboHorsListe(res.map(e => {
    if (!e.choix?.pourquoi || !MON_ETAB.test(e.choix.pourquoi) || (rap && rap(e))) return e;
    const x = sansMonEtab(e.choix.pourquoi);
    return { ...e, choix: { ...e.choix, pourquoi: x } };
  }));
}
const MON_ETAB = /\b(?:ton|ta|tes)\s+(?:propre\s+)?(?:établissement|laboratoire|labo|université|équipe|unité|institution)s?\b/iu;
/** Retire le membre de phrase qui prête à l'événement un lien avec la structure de la personne. */
export const sansMonEtab = (s: string) => {
  const morceaux = s.split(/(?<=[.;:,])\s+|\s+(?=et\s)/u).filter(m => !MON_ETAB.test(m));
  const r = morceaux.join(' ').replace(/^(?:et\s+)/iu, '').replace(/[,;:]\s*$/u, '').trim();
  return r.length >= 12 ? r.charAt(0).toUpperCase() + r.slice(1) + (/[.!?]$/.test(r) ? '' : '.') : '';
};
export type DemandeClassement = { etat: string; demande_le: string } | null;
export type EtatClassement = { perime: boolean; cree_le: string | null; empreinte: string | null; demande: DemandeClassement };
let tableClassements: { le: number; ok: boolean; demandes: boolean } | null = null;
async function tablesClassement(c: pg.PoolClient) {
  if (!tableClassements || Date.now() - tableClassements.le > 600_000) {
    const r = (await c.query(`select to_regclass('app.classements') t, to_regclass('app.classements_demandes') d`)).rows[0];
    tableClassements = { le: Date.now(), ok: !!r.t, demandes: !!r.d };
  }
  return tableClassements;
}
/** Demande de classement en cours pour ce compte (038), ou null. */
export async function lireDemande(c: pg.PoolClient, p: Profil): Promise<DemandeClassement> {
  try {
    if (!(await tablesClassement(c)).demandes) return null;
    const r = (await c.query('select etat, demande_le from app.classements_demandes where user_id = $1', [p.user_id])).rows[0];
    return r ? { etat: r.etat, demande_le: new Date(r.demande_le).toISOString() } : null;
  } catch (e) { console.error('classement (demande) :', (e as Error).message); return null; }
}
/** Classement Opus du profil (table app.classements, 037). perime : fait sur un profil qui a changé depuis. Jamais
 *  d'erreur : sans table ou sans classement, null. */
export async function lireClassement(c: pg.PoolClient, p: Profil) {
  try {
    if (!(await tablesClassement(c)).ok) return null;
    const r = (await c.query('select cree_le, empreinte, items, vus from app.classements where user_id = $1', [p.user_id])).rows[0];
    if (!r) return null;
    const { classementAJour } = await import('./classement');
    const perime = !classementAJour(p, r.empreinte);
    return { cree_le: new Date(r.cree_le).toISOString(), empreinte: r.empreinte as string, items: r.items, vus: r.vus, perime, demande: perime ? await lireDemande(c, p) : null };
  } catch (e) { console.error('classement :', (e as Error).message); return null; }
}

// ---------- Compteurs (F02) et sujets voisins (F01) ----------

export type CompteSujet = { mot: string; liste: number; loin: number; masques: number; motifs: Partial<Record<Motif, number>> };
/** Pour chaque sujet : combien d'événements la LISTE montre avec ce sujet comme raison (même tri, même format que
 *  l'agenda), combien sont dans « plus loin », et combien sont masqués par un réglage (type, format, écartés, trajet). */
export function compterSujets(d: Donnees, p: Profil, sujets: Sujet[], domaines: Sujet[] = []): CompteSujet[] {
  return compterDetail(d, p, sujets, domaines).comptes;
}
/** Comme compterSujets, et renvoie aussi le classement de la liste (le compteur en direct s'en sert pour « pour toi »
 *  sans refaire un classement). Les domaines entrent dans le classement comme dans l'agenda (R16), mais seuls les
 *  sujets demandés sont comptés. */
export function compterDetail(d: Donnees, p: Profil, sujets: Sujet[], domaines: Sujet[] = [], generalConnu?: Map<string, boolean>, base0?: Trie[]) {
  const tous = [...sujets, ...domaines];
  // D8 (tests C1, 14/12/2026) : la liste comptée est, quand on la donne, celle que la page montre (listeAffichee : classement
  // par Opus, événements hors d'atteinte retirés, raisons de la recherche) ; sinon le tri A2 seul, comme avant.
  const base = base0 ?? classer(d, p, tous, {}, generalConnu);
  const visibles = new Set(base.map(e => e.id));
  const relache = classer(d, p, tous, { relache: true }, generalConnu);
  const comptes: CompteSujet[] = sujets.map(s => {
    const a = { mot: s.mot, liste: 0, loin: 0, masques: 0, motifs: {} as Partial<Record<Motif, number>> };
    const avec = toucheInteret({ genre: 'mot', libelle: s.mot });
    // Même répartition que la page Agenda (dansLaListe).
    // D8 : « 1 plus loin » alors que la case des lointains n'en montrait aucun (Y2) : tout ce qui n'était pas dans la liste
    // comptait « plus loin », y compris un appel masqué d'office (fermé dans 2 jours, ou sans lieu ni date limite). « Plus
    // loin » compte désormais exactement ce que la case ajoute : au-delà du trajet, pas déjà « au cœur », pas masqué.
    for (const e of base) if (avec(e)) { if (dansLaListe(e)) a.liste++; else if (estLointain(e)) a.loin++; }
    for (const e of relache) if (!visibles.has(e.id) && avec(e)) {
      a.masques++;
      for (const m of e.motifs ?? []) a.motifs[m] = (a.motifs[m] ?? 0) + 1;
    }
    return a;
  });
  return { comptes, base };
}
/** P4-05 (passe 4, 02/12/2026) : un seul calcul des nombres affichés. « animaux en ville » valait 40 à l'accueil, 21 à 32
 *  dans la colonne et 19 dans les réglages ; Raphaëlle Branche « 1 à venir » dans les réglages et 0 dans la colonne. Le
 *  nombre d'un sujet, d'un domaine ou d'une personne suivie est partout celui des événements de la LISTE (dansLaListe) qui
 *  le portent en raison, calculé sur le même classement que la page Agenda ; le total « pour toi » est la longueur de cette
 *  liste. Les nombres « à venir en tout » d'une personne (compterNoms) ne sont plus qu'une précision entre parenthèses. */
export const toucheInteret = (i: { genre: string; libelle: string }) => (e: Trie) =>
  e.raisons.some(r => r.genre === i.genre && normaliser(r.libelle) === normaliser(i.libelle));
export const nombreInteret = (base: Trie[], i: { genre: string; libelle: string }) => base.filter(e => dansLaListe(e) && toucheInteret(i)(e)).length;
// E9 (passe C2) : « 58 événements dans l'agenda contre 62 dans les réglages pour le même trajet » (Z1), 16 contre 24 (Z4).
// Les réglages ne comptaient que les événements munis d'une raison, alors que la page compte toute la liste : un choix d'Opus
// sans raison des règles (Penser le maritime 6, Quantifier l'écologie ?) entrait dans l'agenda mais pas dans les réglages
// (82 contre 79 mesurés sur Z2, 52 contre 49 sur Z4). Un seul nombre : celui des fiches de la liste.
export const nombrePourToi = (base: Trie[]) => base.filter(dansLaListe).length;
/** E9 : ce que la page garde de la liste triée, et donc ce que tous les compteurs comptent : événements du jour finis ou hors
 *  d'atteinte retirés (P7-04), œuvres seulement si « À voir aussi » les retient (062). */
export function listeDeLaPage(l: Trie[], ajd: string, maintenantMin: number): Trie[] {
  const atteignables = l.filter(e => !horsDAtteinte(e, ajd, maintenantMin));
  const oeuvres = new Set(aVoirAussi(atteignables, ajd).map(e => e.id));
  return atteignables.filter(e => !estOeuvre(e) || oeuvres.has(e.id));
}

/** Termes voisins d'un sujet qui ne trouve rien, pris dans les DONNÉES RÉELLES (mots-clés des sources et mots du sujet
 *  lui-même), jamais inventés par un modèle. Chacun est compté par la même correspondance que la liste. */
const TROP_LARGES = new Set(['france', 'etat', 'etats', 'europe', 'monde', 'juif', 'juifs', 'juive', 'ocean', 'mer', 'histoire', 'societe',
  'politique', 'science', 'sciences', 'recherche', 'culture', 'patrimoine', 'conference', 'conferences', 'seminaire', 'colloque', 'ia', 'sante',
  'droit', 'art', 'arts', 'nature', 'environnement', 'education', 'femmes', 'hommes', 'ville', 'villes', 'territoire', 'territoires']);
const QUALIFIEURS_VOISINS = new Set(['relations', 'relation', 'rapports', 'droits', 'droit', 'humains', 'humain', 'humaine', 'humaines',
  'homme', 'hommes', 'human', 'humans', 'domestique', 'domestiques', 'historique', 'historiques', 'urbain', 'urbaine', 'urbains', 'urbaines',
  'internationales', 'internationaux', 'nature', 'naturel', 'naturelle', 'environnement', 'environnemental', 'environnementale']);
export function voisins(d: Donnees, p: Profil, s: Sujet, deja: string[], domaines: Sujet[] = [], max = 3) {
  const memeFamille = (a: string, b: string) => {
    const ra = racine(a), rb = racine(b);
    if (ra === rb) return true;
    let k = 0; while (k < ra.length && k < rb.length && ra[k] === rb[k]) k++;
    // Préfixe commun de 6 lettres, et l'un est le début de l'autre (« animal », « animalité ») ou ils ne diffèrent que par
    // la fin (« domestique » et « domestication » ne sont plus de la même famille).
    return k >= 6 && (k === Math.min(ra.length, rb.length) || Math.max(ra.length, rb.length) - k <= 2);
  };
  const cles = [...new Set(s.termes.flatMap(t => t.forts.length ? t.forts : t.porteurs))].filter(m => m.length > 3);
  if (!cles.length) return [];
  const exclus = new Set([...deja, s.mot].map(normaliser));
  const candidats = new Map<string, { brut: string; proximite: number; freq: number; unMot?: boolean }>();
  // P4-08 (passe 4, 02/12/2026) : « sûreté nucléaire » pour « droit des sûretés », « protection », « agency », « agence » ou
  // « soft power » pour « Agence de protection de l'environnement » et « pouvoir exécutif », « associations de cultures »
  // (agronomie) pour « relations interspécifiques ». Un voisin tiré d'un seul mot commun doit relever d'un domaine de la
  // personne (vérifié plus bas sur ses événements) ; un mot ambigu ou trop large ne rapproche jamais ; un sujet de plusieurs
  // mots ne se découpe pas en mots isolés.
  const plusieursMots = cles.filter(k => !GENERIQUES.has(k) && !QUALIFIEURS_VOISINS.has(k)).length >= 2;
  const ajouter = (brut: string, proximite: number, unMot = false) => {
    const n = normaliser(brut);
    if (n.length < 4 || exclus.has(n) || n.split(' ').length > 4) return;
    if (/^[a-z0-9]+(-[a-z0-9]+)+$/.test(String(brut).trim())) return;   // identifiant de rubrique, pas un mot (P1, P2)
    if (!n.includes(' ') && TROP_LARGES.has(n)) return;                    // « France », « État », « juif », « ocean » (P2, P4)
    const porteurs = porteursDe(n);
    if (!porteurs.length || porteurs.every(m => GENERIQUES.has(m))) return;
    const x = candidats.get(n);
    if (x) { x.freq++; x.proximite = Math.max(x.proximite, proximite); if (!unMot) x.unMot = false; } else candidats.set(n, { brut, proximite, freq: 1, unMot });
  };
  // Les mots du sujet lui-même, tels que la personne les a écrits (« montagne » pour « géographie de la montagne »).
  const motsBruts = s.mot.split(/[\s'’\-]+/).filter(w => w.length > 3);
  for (const w of motsBruts) if (!plusieursMots && cles.some(k => memeFamille(normaliser(w), k)) && !GENERIQUES.has(normaliser(w)) && !QUALIFIEURS_VOISINS.has(normaliser(w)) && !motAmbigu(normaliser(w)) && !TROP_LARGES.has(normaliser(w))) ajouter(w.toLocaleLowerCase('fr'), 2, true);
  // Les mots-clés des sources qui partagent un mot avec le sujet ou ses équivalents.
  // Tests à l'aveugle T8 et T9 (01/12/2026) : « relations internationales » et « droits de l'homme » proposés pour
  // « relations interspécifiques » ou « anthropologie de la nature », « travail domestique » pour « domestication »,
  // « magnétisme animal » pour « animal studies ». Un mot qui qualifie sans porter le sujet (relations, droits, humains,
  // urbain…) ne suffit plus à rapprocher, et un sujet d'une famille (études animales, histoire rurale) ne propose que des
  // termes de sa famille.
  const familles = FAMILLES.familles.filter(f => s.familles?.includes(f.nom));
  const deLaFamille = (n: string) => familles.some(f => !f.exclus.some(x => dans(n, x)) && (f.forts.some(x => dans(n, x)) || f.faibles.some(x => dans(n, x))));
  for (const { e } of d.prep) for (const th of e.themes) {
    const n = normaliser(th);
    if (familles.length && !deLaFamille(n)) continue;
    const communs = porteursDe(n).filter(m => !QUALIFIEURS_VOISINS.has(m) && cles.some(k => memeFamille(m, k)));
    const commun = communs.length;
    // Un terme fort de la famille vaut voisin même sans mot commun (« relations entre espèces » pour « relations interspécifiques »).
    const fort = familles.some(f => f.forts.some(x => dans(n, x)));
    // P4-08 : un seul mot commun ambigu ou trop large (« protection », « pouvoir », « agency ») ne rapproche pas ; un mot isolé
    // ne remplace pas un sujet de plusieurs mots.
    if (!fort && commun === 1 && (motAmbigu(communs[0]) || TROP_LARGES.has(communs[0]) || (plusieursMots && porteursDe(n).length < 2))) continue;
    if (commun || fort) ajouter(th, commun + (fort ? 1 : 0), !fort && commun === 1);
  }
  // Tri grossier d'abord (correspondance seule, sans réglages), puis compte exact pour les meilleurs.
  // Le même objet Sujet sert aux deux étapes, pour que la mémoire de correspond() évite de tout recomparer.
  // P4-08 : mots porteurs des domaines déclarés (« droit », « prive » pour « Droit privé »), pour vérifier qu'un voisin tiré
  // d'un seul mot relève de la discipline de la personne : au moins la moitié de ses événements la nomment (titre, mots-clés
  // de la source, étiquettes). Sans domaine déclaré, un tel voisin n'est pas proposé.
  // Le domaine en entier (« droit social », pas « droit » : « L'Indépendance américaine » porte « droit constitutionnel »).
  const motsDomaine = domaines;
  const dansDomaine = (ch: Champs) => domaines.some(dm => correspond(dm, ch) || confirmeExact(dm, ch));
  const tries = [...candidats.values()].sort((a, b) => b.proximite - a.proximite || b.freq - a.freq).slice(0, 30)
    .map(c => ({ brut: c.brut, unMot: !!c.unMot, sj: construireSujet(c.brut) }))
    .filter(c => { const l = d.prep.filter(x => correspond(c.sj, x.champs)); return l.length > 0 && (!c.unMot || (motsDomaine.length > 0 && l.filter(x => dansDomaine(x.champs)).length * 2 >= l.length)); })
    .slice(0, 8);
  if (!tries.length) return [];
  // R20 (30/11/2026) : le compteur en direct refaisait, pour chaque candidat, deux classements complets de l'agenda
  // (environ 80 par requête pour 5 sujets rares). Même résultat, bien moins de travail : un événement n'entre dans la
  // liste que par une personne suivie, un domaine, un pont ou le candidat lui-même. Ce « fond » est calculé une fois ;
  // chaque candidat ne classe que ses propres événements plus ce fond, dans l'ordre d'origine (le dédoublonnage garde
  // ainsi le même exemplaire), avec le seuil « trop général » mesuré sur TOUS les événements.
  const fond = new Set(d.prep.filter(x => p.suivies.some(nm => personneDans(x.e, nm))
    || domaines.some(dm => correspond(dm, x.champs)) || (p.curiosite > 0 && pontDans(d, x.champs) != null)));
  const generalDomaines = domaines.map(dm => [dm.mot, estGeneral(d, dm)] as [string, boolean]);
  const res: { terme: string; liste: number; loin: number }[] = [];
  for (const c of tries) {
    const siens = new Set(d.prep.filter(x => correspond(c.sj, x.champs)));
    const sous: Donnees = { ...d, prep: d.prep.filter(x => siens.has(x) || fond.has(x)) };
    const general = new Map<string, boolean>([[c.sj.mot, siens.size > Math.max(6, d.prep.length * 0.12)], ...generalDomaines]);
    const [n] = compterDetail(sous, p, [c.sj], domaines, general).comptes;
    if (n.liste + n.loin > 0) res.push({ terme: c.brut, liste: n.liste, loin: n.loin });
  }
  return res.sort((a, b) => (b.liste > 0 ? 1 : 0) - (a.liste > 0 ? 1 : 0) || b.liste + b.loin - (a.liste + a.loin)).slice(0, max);
}

// R40 (30/11/2026) : les intervenants de tous les événements (passés compris) étaient relus en base à chaque frappe
// du compteur. Données publiques, gardées 10 minutes par instance comme dans api/noms.ts, déjà normalisées et découpées.
// cacheIntervenants : dans E(), un par espace (049).
// 21/12/2026 (lenteur de /agenda, profil à 13 personnes suivies sans intervention dans la liste : 1,2 à 1,7 s par page,
// mesuré entre les repères « colonne » et « noms ») : chaque nom relisait tous les mots de toutes les lignes (intervenants de
// tous les événements, puis titre et résumé des 9 500 événements à venir) avec une distance d'édition par mot. Un index
// mot -> lignes, fait une fois par liste, ne fait plus lire en entier que les lignes qui contiennent le nom de famille ou un
// mot proche (procheFamille). Réponse identique : sans un tel mot, nomDansMots répond déjà non ; une distance d'édition
// d'au plus 2 laisse au plus 2 lettres d'écart de longueur ; les lignes candidates gardent leur ordre d'origine.
type IndexMots = { parLongueur: Map<number, string[]>; lignes: Map<string, number[]> };
function indexMotsDe(listes: string[][]): IndexMots {
  const lignes = new Map<string, number[]>();
  for (let i = 0; i < listes.length; i++) for (const w of listes[i]) {
    const l = lignes.get(w);
    if (!l) lignes.set(w, [i]); else if (l[l.length - 1] !== i) l.push(i);
  }
  const parLongueur = new Map<number, string[]>();
  for (const w of lignes.keys()) { const x = parLongueur.get(w.length); if (x) x.push(w); else parLongueur.set(w.length, [w]); }
  return { parLongueur, lignes };
}
function lignesCandidates(ix: IndexMots, nom: string): number[] {
  const cherche = chercheDe(nom);
  if (cherche.length < 2) return [];
  const famille = cherche[cherche.length - 1];
  // Comme candidatsNoms : égalité stricte jusqu'à 6 lettres, une faute jusqu'à 8, deux au-delà ; un mot qui a plus de 2k
  // lettres de différence (comptées sans ordre) est écarté sans calculer la distance.
  const k = famille.length > 8 ? 2 : famille.length > 6 ? 1 : 0;
  if (k === 0) return [...(ix.lignes.get(famille) ?? [])];
  const compte = new Map<number, number>();
  for (let i = 0; i < famille.length; i++) { const ch = famille.charCodeAt(i); compte.set(ch, (compte.get(ch) ?? 0) + 1); }
  const ecart = (w: string) => {
    const reste = new Map(compte); let n = 0;
    for (let i = 0; i < w.length; i++) { const ch = w.charCodeAt(i), r = reste.get(ch) ?? 0; if (r > 0) reste.set(ch, r - 1); else n++; }
    return n + (famille.length - (w.length - n));
  };
  const res = new Set<number>();
  for (let L = famille.length - k; L <= famille.length + k; L++) for (const w of ix.parLongueur.get(L) ?? [])
    if (ecart(w) <= 2 * k && procheFamille(w, famille)) for (const i of ix.lignes.get(w)!) res.add(i);
  return [...res].sort((a, b) => a - b);
}
const indexTextes = new WeakMap<object, IndexMots>();
/** Les noms suivis : combien d'événements (à venir et passés) les citent parmi les intervenants. */
export async function compterNoms(c: pg.PoolClient, noms: string[]) {
  const s_ = E();
  if (!noms.length) return [];
  // Passe 3 (P3-04) : relu au plus une fois par heure (quota de transfert de Neon).
  if (!s_.cacheIntervenants || Date.now() - s_.cacheIntervenants.le > 3600_000) {
    const rows = (await c.query(`select id, intervenants, to_char(coalesce(date_fin, date_debut),'YYYY-MM-DD') fin from evenements where not masque and intervenants <> ''`)).rows as { id: string; intervenants: string; fin: string }[];
    s_.cacheIntervenants = { le: Date.now(), lignes: rows.map(r => ({ id: r.id, mots: normaliser(r.intervenants).split(' '), fin: r.fin })) };
  }
  const ajd = aujourdhui();
  const lignes = s_.cacheIntervenants.lignes;
  const ix = s_.cacheIntervenants.index ??= indexMotsDe(lignes.map(r => r.mots));
  const prep = s_.cacheEv?.prep ?? [];
  const ixTextes = () => { let x = indexTextes.get(prep); if (!x) { x = indexMotsDe(prep.map(p => motsTexte(p.champs))); indexTextes.set(prep, x); } return x; };
  const res = noms.map(nom => {
    if (nomTropVague(nom)) return { nom, vague: true, avenir: 0, passes: 0 } as Compte;
    const trouves = lignesCandidates(ix, nom).map(i => lignes[i]).filter(r => nomDansMots(r.mots, nom));
    const avenir = trouves.filter(r => r.fin >= ajd).length;
    // P9-02 : « 1 à venir, hors de ta liste » pour une intervention du jour même déjà commencée (Raphaëlle Branche, 13 h 30,
    // vue à 22 h 50) : celles du jour sont comptées à part, la page dit alors qu'elle a lieu aujourd'hui.
    const aujourdhuiSeul = trouves.filter(r => r.fin === ajd).length;
    // Passe 3 (P3-22, P8) : « aucune intervention connue » pour Éric Baratay alors qu'un appel le cite. Les événements à
    // venir (déjà en mémoire, aucune lecture de la base) qui le nomment dans leur titre ou leur résumé sont comptés à part.
    const mentions = avenir ? 0 : lignesCandidates(ixTextes(), nom).filter(i => nomDansMots(motsTexte(prep[i].champs), nom)).length;
    // P5-04 (passe 5) : sans intervention à venir, la dernière connue (titre et date), pour montrer que la personne est bien
    // reconnue et cherchée (« impossible de savoir si elle n'intervient nulle part ou si ses interventions ne sont pas
    // collectées », P10). Une seule lecture de la base, pour les titres des seules dernières interventions.
    const passee = avenir ? undefined : trouves.filter(r => r.fin < ajd).sort((a, b) => b.fin.localeCompare(a.fin))[0];
    return { nom, vague: false, avenir, aujourdhui: aujourdhuiSeul, passes: trouves.length - avenir, mentions, ...(passee ? { derniereId: passee.id, derniereFin: passee.fin } : {}) } as Compte;
  });
  const ids = res.map(x => x.derniereId).filter((x): x is string => !!x);
  if (ids.length) {
    const titres = new Map((await c.query('select id, titre from evenements where id = any($1)', [ids])).rows.map(r => [r.id as string, r.titre as string]));
    for (const x of res) { const t = x.derniereId && titres.get(x.derniereId); if (t) x.derniere = `« ${t.slice(0, 90)} » (${x.derniereFin!.split('-').reverse().join('/')})`; }
  }
  for (const x of res) { delete x.derniereId; delete x.derniereFin; }
  return res;
}
type Compte = { nom: string; vague: boolean; avenir: number; aujourdhui?: number; passes: number; mentions?: number; derniereId?: string; derniereFin?: string; derniere?: string };
const motsTexteMemo = new WeakMap<Champs, string[]>();
const motsTexte = (ch: Champs) => { let m = motsTexteMemo.get(ch); if (!m) { m = `${ch.titre} ${ch.resume}`.split(' '); motsTexteMemo.set(ch, m); } return m; };

/** Nombre d'événements à venir que chaque sujet et chaque nom suivi trouvent (réglages). */
export async function compteurs(c: pg.PoolClient, p: Profil) {
  const d = await chargerDonnees(c, p);
  const { sujets, domaines } = await sujetsDuTri(c, p);
  // D8 : mêmes nombres que les pastilles de l'agenda (liste affichée, classement par Opus compris).
  // F5 (C3) : même règle que le compteur en direct (/api/compter) : un classement que seul le trajet rend périmé reste compté,
  // sinon le nombre de la page et le premier nombre du compteur, pour la même durée, différaient (44 puis 48, Z6).
  const { comptes, base } = compterDetail(d, p, sujets, domaines, undefined, await listeAffichee(c, p, d, [...sujets, ...domaines], { classementDe: p }));
  return {
    sujets: Object.fromEntries(comptes.map(x => [x.mot, x])),
    // P4-05 : même nombre que la colonne de l'agenda pour une personne suivie (événements de la liste qui la citent).
    noms_liste: Object.fromEntries(p.suivies.map(nm => [nm, nombreInteret(base, { genre: 'personne', libelle: nm })])),
    pour_toi: nombrePourToi(base),
    voisins: Object.fromEntries(sujets.filter((s, i) => comptes[i].liste + comptes[i].loin === 0).map(s => [s.mot, voisins(d, p, s, p.mots, domaines)])),
    noms: Object.fromEntries((await compterNoms(c, p.suivies)).map(x => [x.nom, x])),
    total: d.prep.length,
    // AFF-R1 (21/12/2026) : la page des réglages en tire aussi les suggestions « Pour t'inspirer » (même calcul que /api/compter),
    // pour arriver complète au premier affichage au lieu de grandir quand la réponse arrive (CLS 0,03 à 0,10).
    interne: { d, sujets, domaines },
  };
}

// ---------- Noms connus (F10 : suggestion pendant la saisie) ----------

const PARTICULES = '(?:de |du |des |da |di |van |von |der |le |la |del |dos |ben |el )?';
const NOM_RE = new RegExp(`^(\\p{Lu}[\\p{L}'’\\-]+(?:\\s+${PARTICULES}\\p{Lu}[\\p{L}'’\\-]+){1,3})`, 'u');
/** Découpe un champ « intervenants » en personnes (nom et précision : établissement, fonction), sans rien inventer. */
export function personnesDe(intervenants: string) {
  const morceaux: string[] = [];
  let prof = 0, cur = '';
  for (const ch of intervenants) {
    if (ch === '(') prof++;
    if (ch === ')') prof = Math.max(0, prof - 1);
    if (prof === 0 && (ch === ',' || ch === ';')) { morceaux.push(cur); cur = ''; } else cur += ch;
  }
  morceaux.push(cur);
  const res: { nom: string; precision: string }[] = [];
  for (let m of morceaux.flatMap(x => x.split(/\s+(?:et|and|und|e|y)\s+(?=\p{Lu})/u))) {
    m = m.trim().replace(/^(?:organisé(?:e|es)? par|avec|modérat(?:eur|rice)|par|direction|sous la direction de|with|chair)\s+/i, '');
    const n = m.match(NOM_RE);
    if (n && n[1].split(/\s+/).length >= 2 && !/^(Université|Collège|Institut|Centre|Maison|École|Laboratoire|Musée)\b/u.test(n[1])) {
      res.push({ nom: n[1].trim(), precision: m.slice(n[1].length).replace(/^[\s,(]+|[\s)]+$/g, '').slice(0, 80) });
    } else if (res.length && m) res[res.length - 1].precision ||= m.trim().slice(0, 80);
  }
  return res;
}


/** D8 (tests C1, 14/12/2026) : la liste telle que la page Agenda la montre, pour que les pastilles, les compteurs de l'accueil
 *  et des réglages, la case des lointains et la recherche d'un sujet comptent la même chose : tri A2 puis classement par Opus
 *  (trierAvec), événements du jour finis ou hors d'atteinte retirés, raisons ajoutées par la recherche libre des sujets. */
export async function listeAffichee(c: pg.PoolClient, p: Profil, d: Donnees, tous: Sujet[], opts: Options = {}): Promise<Trie[]> {
  const classes = await trierAvec(c, p, tous, opts, d);
  const [h, m] = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()).split(':').map(Number);
  const ajd = aujourdhui();
  const { avecRaisonsRecherche } = await import('./raisons-recherche');
  return avecRaisonsRecherche(d, { ...p, mots: tous.filter(s => !s.domaine).map(s => s.mot) }, listeDeLaPage(classes, ajd, h * 60 + m));
}
