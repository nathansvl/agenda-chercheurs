// Tri des événements pour une personne : explicable (F6), sans appel à un modèle au moment de l'affichage.
// Les sujets sont comparés avec leurs équivalents (synonymes, traductions) posés par Sonnet 5.5 à l'enregistrement,
// et au TEXTE VISIBLE des événements. La raison affichée est toujours le mot de la personne.
// Une seule fonction de correspondance sert partout : la liste, les compteurs des réglages, le compteur en direct
// pendant la saisie et les sujets voisins proposés (F02 : un compteur compte exactement ce que la liste montre).
import type pg from 'pg';
import type { Profil } from './profil';
import { distanceKm, tempsEstime, cercle, fourchette } from './lieux';

export type Raison = { genre: 'mot' | 'personne' | 'pont'; libelle: string; source?: string; discipline?: string; terme?: string; ou?: 'titre' | 'resume' | 'mots_cles'; domaine?: boolean; proche?: boolean };
export type Evenement = {
  id: string; titre: string; type: string; date_debut: string; heure_debut: string; heure_fin: string; date_fin: string | null;
  date_limite: string | null; lieu: string; ville: string; pays: string; lat: number | null; lon: number | null; en_ligne: boolean;
  intervenants: string; resume: string; themes: string[]; disciplines: string[]; acces: string; lien: string; verifie_le: string | null;
  etiquettes: string[]; langue?: string; seances: string[]; prix: string; gratuit: boolean | null; jauge: string; visio: boolean | null; source: string;
};
/** Un appel à contributions pour une revue (pas de colloque derrière). */
export const estRevue = (e: Evenement) => (e.type === 'appel') && /(revue|journal|numéro|numero|dossier thématique|special issue|themed collection|varia|ouvrage collectif)/i.test(`${e.titre} ${e.resume}`);
export type Zone = 'proche' | 'ailleurs' | 'loin' | 'sans_lieu';
/** Pourquoi un événement qui correspond aux sujets n'est pas dans la liste (vue « relâchée » seulement). */
export type Motif = 'type' | 'format' | 'gratuit' | 'ecarte' | 'trajet';
export type Trie = Evenement & { score: number; raisons: Raison[]; minutes: number | null; minutesMax: number | null; zone: Zone; exceptionnel: boolean; cercle: string; avis: string | null; prochaine: string; motifs?: Motif[] };

export const normaliser = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const dans = (texte: string, terme: string) => terme.length > 1 && (' ' + texte + ' ').includes(' ' + terme + ' ');

function levenshtein(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const proche = (m: string, c: string) => m === c || (c.length > 4 && levenshtein(m, c) <= 1) || (c.length > 7 && levenshtein(m, c) <= 2);

/** Un nom suivi (prénom et nom) apparaît-il parmi les intervenants ? Le nom de famille doit y être, le prénom aussi
 *  (ou son initiale). Tolère une faute de frappe. Un nom d'un seul mot ne suffit jamais. */
export function nomPresent(intervenants: string, nom: string) {
  return nomDansMots(normaliser(intervenants).split(' '), nom);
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
  const cherche = normaliser(nom).split(' ').filter(x => x.length > 1);
  if (cherche.length < 2) return false;
  const famille = cherche[cherche.length - 1], prenoms = cherche.slice(0, -1);
  for (let i = 0; i < mots.length; i++) {
    if (!proche(mots[i], famille)) continue;
    const avant = mots.slice(Math.max(0, i - 3), i);
    if (prenoms.every(p => avant.some(m => proche(m, p) || (m.length === 1 && m === p[0])))) return true;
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
export const dansLaListe = (e: Trie) => e.zone !== 'loin' || (e.raisons.some(r => r.genre === 'personne') && !estEcheance(e));
/** R34 (30/11/2026) : ce que la grille du CALENDRIER montre : la liste, plus les événements lointains enregistrés.
 *  Le nombre annoncé au-dessus de la vue se calcule avec la même fonction que la grille. */
export const dansLeCalendrier = (e: Trie) => dansLaListe(e) || e.avis === 'jyvais' || e.avis === 'interesse';

/** Temps de train réels (table calculée sur les horaires SNCF) depuis le point de départ : gare la plus proche de chaque bout
 *  (à moins de 20 km), plus le trajet d'accès estimé (10 min + 2 min par km). Renvoie une fonction (lat, lon) -> minutes ou undefined. */
export async function tempsTrainDepuis(c: pg.PoolClient, depart: { lat: number; lon: number }) {
  const gares = (await c.query('select id, lat, lon from gares')).rows as { id: string; lat: number; lon: number }[];
  if (!gares.length) return null;
  // Tests à l'aveugle T6 et T7 (01/12/2026) : Paris à 4 h 10 de Saint-Étienne (2 h 50 en vrai), Lyon à 1 h 25. Seules les
  // 3 gares les plus proches de chaque bout comptaient : au centre de Paris ce sont des haltes de RER, et la gare de Lyon,
  // à 2 km, était ignorée ; à Saint-Étienne, Châteaucreux n'est que la 4e. Toutes les gares à moins de 20 km comptent
  // désormais, le trajet d'accès (10 min + 2 min par km) départageant naturellement les plus lointaines.
  const proches = (lat: number, lon: number) => gares.map(g => ({ g, km: distanceKm({ lat, lon }, g) })).filter(x => x.km < 20);
  const acces = (km: number) => (km < 1.5 ? 10 : 10 + km * 2);
  const departs = proches(depart.lat, depart.lon);
  if (!departs.length) return null;
  const table = new Map<string, number>();
  const accesDe = new Map(departs.map(d => [d.g.id, acces(d.km)]));
  for (const r of (await c.query('select de, a, minutes from temps_train where de = any($1)', [departs.map(d => d.g.id)])).rows) {
    const m = r.minutes + accesDe.get(r.de)!;
    if (m < (table.get(r.a) ?? Infinity)) table.set(r.a, m);
  }
  for (const d of departs) table.set(d.g.id, Math.min(table.get(d.g.id) ?? Infinity, acces(d.km)));
  return (lat: number, lon: number) => {
    let mieux: number | undefined;
    for (const a of proches(lat, lon)) { const t = table.get(a.g.id); if (t != null) { const total = t + acces(a.km); if (mieux == null || total < mieux) mieux = total; } }
    return mieux == null ? undefined : Math.round(mieux / 5) * 5;
  };
}

/** Carte des trajets (K3, 28/11/2026) : gares réellement atteignables en train depuis le point de départ, avec leur temps
 *  (horaires SNCF, même calcul que le tri). Sert à dessiner les « anneaux » vrais au lieu de cercles géométriques. */
export async function garesAtteignables(c: pg.PoolClient, depart: { lat: number; lon: number }, max: number) {
  const gares = (await c.query('select id, lat, lon from gares')).rows as { id: string; lat: number; lon: number }[];
  // Toutes les gares à moins de 20 km du départ, comme le tri (tempsTrainDepuis).
  const departs = gares.map(g => ({ g, km: distanceKm(depart, g) })).filter(x => x.km < 20);
  if (!departs.length) return [];
  const acces = (km: number) => (km < 1.5 ? 10 : 10 + km * 2);
  const table = new Map<string, number>();
  const accesDe = new Map(departs.map(d => [d.g.id, acces(d.km)]));
  for (const r of (await c.query('select de, a, minutes from temps_train where de = any($1) and minutes <= $2', [departs.map(d => d.g.id), max])).rows) {
    const m = r.minutes + accesDe.get(r.de)!;
    if (m < (table.get(r.a) ?? Infinity)) table.set(r.a, m);
  }
  const parId = new Map(gares.map(g => [g.id, g]));
  return [...table].filter(([, m]) => m <= max).map(([id, m]) => { const g = parId.get(id)!; return [Math.round(g.lon * 1e4) / 1e4, Math.round(g.lat * 1e4) / 1e4, Math.round(m)]; });
}

export async function chargerEvenements(c: pg.PoolClient, depuis = aujourdhui()) {
  return (await c.query(`select id, titre, type, to_char(date_debut,'YYYY-MM-DD') date_debut, heure_debut, heure_fin, to_char(date_fin,'YYYY-MM-DD') date_fin,
      to_char(date_limite,'YYYY-MM-DD') date_limite, lieu, ville, pays, lat, lon, en_ligne, intervenants,
      -- Résumés de l'ancien agenda rédigés par un modèle : ni affichés ni utilisés pour le tri (règle des faits recopiés).
      case when source = 'ancien-agenda' then '' else resume end as resume, themes, disciplines, acces, lien,
      to_char(verifie_le,'YYYY-MM-DD') verifie_le, etiquettes, langue, prix, gratuit, jauge, visio, source, array(select to_char(s,'YYYY-MM-DD') from unnest(seances) s order by s) seances
    from evenements where not masque and (coalesce(date_fin, date_debut) >= $1 or (date_limite is not null and date_limite >= $1))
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
  'international', 'internationale', 'contemporain', 'contemporaine', 'histoire', 'history', 'politique', 'politiques', 'culture', 'culturel', 'culturelle']);
// Pluriel et féminin (tests à l'aveugle T6, 01/12/2026 : « droit américain » ne trouvait pas « L'Indépendance américaine »,
// « américaine » n'ayant pas la racine d'« américain »). « droite » (la droite politique) n'est pas « droit ».
const racine = (m: string) => m.length > 4 && m !== 'droite' && m !== 'droites' ? m.replace(/(aux|eaux|s|x)$/, '').replace(/e+$/, '') : m;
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
  /** Termes proches du même domaine (024) : trouvés seulement en expression entière, ils comptent moitié moins. */
  proches: { n: string; brut: string; mots: number }[] };

const porteursDe = (n: string) => n.split(' ').filter(m => m.length > 2 && !VIDES.has(m));
/** Un sujet et ses équivalents (synonymes, traductions). Le contexte sert à lever l'ambiguïté d'un mot isolé :
 *  les mots porteurs des expressions équivalentes (pour « genre » : sexe, femmes…), sauf les traductions du mot lui-même. */
export function construireSujet(mot: string, expansions: string[] = [], proches: string[] = []): Sujet {
  const affichage = new Map<string, string>();
  for (const t of [mot, ...expansions]) { const n = normaliser(t); if (n.length > 1 && !affichage.has(n)) affichage.set(n, t); }
  const termes = [...affichage.keys()].map(n => { const porteurs = porteursDe(n); return { n, porteurs, forts: porteurs.filter(m => !GENERIQUES.has(m)) }; });
  const seuls = new Set(termes.filter(t => t.porteurs.length <= 1).flatMap(t => t.porteurs.map(racine)));
  const contexte = new Set(termes.filter(t => t.porteurs.length >= 2).flatMap(t => t.forts.map(racine)).filter(r => !seuls.has(r) && r.length > 3));
  const pris = new Set(affichage.keys());
  const pro = proches.map(t => ({ n: normaliser(t), brut: t })).filter(x => x.n.length > 3 && !pris.has(x.n) && (pris.add(x.n), true))
    .map(x => ({ ...x, mots: porteursDe(x.n).length })).filter(x => x.mots >= 2);   // un mot seul ramène trop de bruit (« écoconception » pour « chimie verte »)
  return { mot, termes, affichage, contexte, proches: pro };
}

export async function sujetsDe(c: pg.PoolClient, userId: string): Promise<Sujet[]> {
  const r = await c.query(`select mot, expansions, proches from mots_cles where user_id = $1 and liste = 'privilegier' order by id`, [userId]);
  return r.rows.map(x => construireSujet(x.mot, x.expansions, x.proches ?? []));
}

type Champs = { titre: string; resume: string; mots_cles: string; themes: string[]; etiquettes: string; tout: Set<string>; propres: Set<string>;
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
  const tout = new Set(`${titre} ${resume} ${themes.join(' ')}`.split(' ').map(racine));
  const rac = (x: string) => x.split(' ').map(racine);
  // Étiquettes tirées du titre et du résumé (etiqueter.ts) : servent à confirmer un mot-clé de source, jamais seules.
  const etiquettes = ' ' + (e.etiquettes ?? []).map(normaliser).join(' | ') + ' ';
  return { titre, resume, mots_cles: themes.join(SEP), themes, etiquettes, tout, propres: nomsPropres(resumeBrut),
    r: { titre: rac(titre), resume: rac(resume), themes: themes.map(rac) } };
};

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
type Trouve = { ou: 'titre' | 'resume' | 'mots_cles'; terme: string; partiel: boolean; proche?: boolean } | null;
const memo = new WeakMap<Sujet, WeakMap<Champs, Trouve>>();
export function correspond(s: Sujet, ch: Champs): Trouve {
  let m = memo.get(s);
  if (!m) { m = new WeakMap(); memo.set(s, m); }
  if (m.has(ch)) return m.get(ch)!;
  const r = correspondre(s, ch) ?? procheDans(s, ch);
  m.set(ch, r);
  return r;
}
/** Le sujet (ou un équivalent) figure dans les étiquettes tirées du contenu ; sans étiquettes, on garde le mot-clé. */
function confirme(s: Sujet, ch: Champs) {
  if (ch.etiquettes.trim() === '') return true;
  return s.termes.some(t => ch.etiquettes.includes(' ' + t.n + ' ') || ch.etiquettes.includes(' ' + t.n + ' |') || ch.etiquettes.includes('| ' + t.n + ' '));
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
        // Un mot-clé de source seul (« patrimoine », « IA » posés en nuage sur toute une rubrique) ne suffit que si le
        // contenu le confirme : les étiquettes tirées du titre et du résumé contiennent le sujet ou un équivalent (test du 29/11/2026).
        if (ch.themes.includes(t.n) && confirme(s, ch)) return { ou: 'mots_cles' as const, terme, partiel: false };
        if (ou === 'mots_cles') continue;
        if (!expressionDans(ch[ou], t.n)) continue;
        if (ctx || (ou === 'resume' && ch.propres.has(racine(u)))) return { ou, terme, partiel: false };
        continue;
      }
      if (ou === 'mots_cles') {
        for (const th of ch.themes) {
          if (expressionDans(th, t.n)) return { ou, terme, partiel: false };
          if (t.forts.length >= 2 && rapproches(ch.r.themes[ch.themes.indexOf(th)], t.forts)) return { ou, terme: motsTrouves(s, t), partiel: true };
        }
        continue;
      }
      if (expressionDans(ch[ou], t.n)) return { ou, terme, partiel: false };
      if (t.forts.length >= 2 && rapproches(ch.r[ou], t.forts)) return { ou, terme: motsTrouves(s, t), partiel: true };
    }
  }
  // Test à l'aveugle T6 : « droit américain » et le colloque « L'Indépendance américaine » (mots-clés de la source : « droit
  // constitutionnel », « États-Unis »). Les mots porteurs répartis entre le titre et les mots-clés de la source, deux champs
  // courts et choisis, valent une correspondance partielle, rangée au titre si l'un d'eux y est. Jamais le résumé.
  for (const t of s.termes) {
    if (t.forts.length < 2) continue;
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
  en: ['the', 'of', 'and', 'in', 'for', 'on', 'with', 'to', 'an', 'is', 'from', 'at', 'by', 'what', 'how', 'why', 'its', 'their', 'between', 'towards'],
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

// ---------- Classement ----------

export type Format = 'les_deux' | 'sur_place' | 'visio';
type Pont = { mot_source: string; discipline: string; equivalent: string };
export type Donnees = {
  prep: { e: Evenement; champs: Champs }[];
  avis: Map<string, string>;
  ponts: Pont[];
  trains: ((lat: number, lon: number) => number | undefined) | null;
};

// Les événements publics changent une fois par jour (collecte) : textes préparés gardés 2 minutes ; temps de train par
// point de départ gardés 10 minutes. Aucune donnée personnelle dans ces caches.
let cacheEv: { le: number; jour: string; prep: Donnees['prep'] } | null = null;
const cacheTrains = new Map<string, { le: number; f: Donnees['trains'] }>();

/** Tests à l'aveugle du 01/12/2026 : préparation commune des événements chargés.
 *  - Langue lue dans le titre quand elle contredit nettement la langue enregistrée (badge et règle de la visio lointaine).
 *  - Ville connue sans coordonnées (« Budapest » rangé sous « Lieu à préciser ») : les coordonnées les plus fréquentes
 *    des autres événements de la même ville, pour calculer le trajet. */
function preparer(ev: Evenement[]) {
  const nv = (v: string) => normaliser(String(v || '').replace(/\(.*\)/, ''));
  const coords = new Map<string, Map<string, { lat: number; lon: number; n: number }>>();
  for (const e of ev) {
    if (e.lat == null || e.lon == null || !e.ville) continue;
    const k = nv(e.ville); if (!k) continue;
    const m = coords.get(k) ?? new Map(); const kk = `${Number(e.lat).toFixed(1)},${Number(e.lon).toFixed(1)}`;
    const x = m.get(kk) ?? { lat: Number(e.lat), lon: Number(e.lon), n: 0 }; x.n++; m.set(kk, x); coords.set(k, m);
  }
  for (const e of ev) {
    const l = langueDuTitre(e.titre);
    if (l && l !== e.langue) e.langue = l;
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
function traductionsDe(prep: Donnees['prep']) {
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
  const tri3 = (w: string) => { const t = new Set<string>(); const x = ` ${w} `; for (let i = 0; i + 3 <= x.length; i++) t.add(x.slice(i, i + 3)); return t; };
  const sim = (a: string, b: string) => { const A = tri3(a), B = tri3(b); let n = 0; for (const t of A) if (B.has(t)) n++; return n / (A.size + B.size - n); };
  const res = new Map<string, string>();
  for (const [x, m] of paires) {
    const o = occ.get(x) ?? 0;
    const [p1, p2] = [...m.entries()].map(([y, n]) => ({ y, n, s: sim(x, y) })).sort((a, b) => b.n - a.n || b.s - a.s);
    if (p1.n < Math.max(1, o * 0.5)) continue;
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
    r = { ...construireSujet(s.mot, [...exp, tr], s.proches.map(x => x.brut)), ...(s.domaine ? { domaine: true } : {}) };
  }
  enrichis.set(s, r);
  return r;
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

export async function chargerDonnees(c: pg.PoolClient, p: Profil): Promise<Donnees> {
  const maintenant = Date.now();
  if (!cacheEv || maintenant - cacheEv.le > 120_000 || cacheEv.jour !== aujourdhui()) {
    const ev = preparer(await chargerEvenements(c));
    cacheEv = { le: maintenant, jour: aujourdhui(), prep: marquerRubriques(ev.map(e => ({ e, champs: champsDe(e) }))) };
  }
  const avis = new Map((await c.query('select evenement_id, valeur from avis where user_id = $1', [p.user_id])).rows.map(r => [r.evenement_id as string, r.valeur as string]));
  const ponts = (await c.query(`select p.mot_source, p.discipline, p.equivalent from ponts_gardes g join ponts p on p.id = g.pont_id where g.user_id = $1 and g.garde`, [p.user_id])).rows as Pont[];
  const depart = p.depart_lat != null && p.depart_lon != null ? { lat: p.depart_lat, lon: p.depart_lon } : null;
  let trains: Donnees['trains'] = null;
  if (depart && p.transport !== 'voiture') {
    const cle = `${depart.lat},${depart.lon}`;
    const x = cacheTrains.get(cle);
    if (x && maintenant - x.le < 600_000) trains = x.f;
    else {
      trains = await tempsTrainDepuis(c, depart);
      if (cacheTrains.size > 200) cacheTrains.clear();
      cacheTrains.set(cle, { le: maintenant, f: trains });
    }
  }
  return { prep: cacheEv.prep, avis, ponts, trains };
}

export type Options = { avecEcartes?: boolean; format?: Format; gratuit?: boolean; relache?: boolean };
/** Temps de trajet d'un événement depuis le point de départ (vrais horaires SNCF quand ils existent, sinon une estimation et sa fourchette). */
function trajetDe(d: Donnees, p: Profil, e: Evenement, depart: { lat: number; lon: number } | null) {
  let minutes: number | null = null, minutesMax: number | null = null;
  if (!e.en_ligne && depart && e.lat != null && e.lon != null) {
    const km = distanceKm(depart, { lat: e.lat, lon: e.lon });
    const voiture = tempsEstime(km, 'voiture');
    const train = d.trains ? d.trains(e.lat, e.lon) : undefined;
    if (p.transport === 'voiture') { minutes = voiture; minutesMax = fourchette(km, voiture)?.[1] ?? null; }
    else if (train != null) minutes = p.transport === 'les_deux' ? Math.min(train, voiture) : train;   // vrais horaires SNCF
    else if (p.transport === 'les_deux') { minutes = voiture; minutesMax = fourchette(km, voiture)?.[1] ?? null; }
    else {
      // Hors du réseau SNCF (étranger surtout) : l'estimation grande vitesse donnait Zurich à 2 h 15 de Saint-Étienne, Oxford
      // à 4 h 15, Munich à 3 h 20 (tests à l'aveugle T6, T7 ; 5 h 45, 8 h et 8 h en vrai). Le haut de la fourchette, qui
      // classe l'événement, est au moins celui d'un trajet avec correspondances : 1 h, puis 80 km à vol d'oiseau par heure.
      minutes = tempsEstime(km, 'train');
      const f = fourchette(km, minutes);
      minutesMax = f ? Math.max(f[1], Math.round((60 + km * 0.75) / 15) * 15) : null;
    }
  }
  return { minutes, minutesMax };
}

/** Format : en visio, seuls les événements qu'on peut suivre à distance ; sur place, pas ceux uniquement en ligne. */
const horsFormat = (e: Evenement, format: Format) => (format === 'visio' && !(e.en_ligne || e.visio === true)) || (format === 'sur_place' && e.en_ligne);

export type OptionsRecherche = { format?: Format; gratuit?: boolean; type?: string; avecEcartes?: boolean };
/** Recherche libre (demandée par 6 personas sur 8, 29/11/2026) : dans TOUS les événements à venir, pas seulement ceux du tri.
 *  Chaque mot tapé doit commencer un mot du titre, des intervenants, du lieu, de la ville, du résumé ou des mots-clés.
 *  R33 (30/11/2026) : les filtres affichés comme actifs (format, « Sans les payants », type) et les événements écartés
 *  s'appliquent aussi à la recherche, avec les mêmes règles que classer ; les sujets et le trajet, eux, ne filtrent pas. */
export function rechercher(d: Donnees, p: Profil, q: string, opts: OptionsRecherche = {}, max = 80): Trie[] {
  const mots = normaliser(q).split(' ').filter(m => m.length > 1);
  if (!mots.length) return [];
  const format: Format = opts.format ?? ((p as any).format as Format) ?? 'les_deux';
  const depart = p.depart_lat != null && p.depart_lon != null ? { lat: p.depart_lat, lon: p.depart_lon } : null;
  const ajd = aujourdhui();
  const res: Trie[] = [];
  for (const { e } of d.prep) {
    if (opts.type && e.type !== opts.type) continue;
    if (horsFormat(e, format)) continue;
    if (opts.gratuit && e.gratuit === false) continue;
    if (d.avis.get(e.id) === 'pas_pour_moi' && !opts.avecEcartes) continue;
    const texte = ' ' + normaliser(`${e.titre} ${e.intervenants} ${e.lieu} ${e.ville} ${e.resume} ${e.themes.join(' ')}`) + ' ';
    if (!mots.every(m => texte.includes(' ' + m))) continue;
    const { minutes, minutesMax } = trajetDe(d, p, e, depart);
    const prochaine = e.seances.find(s => s >= ajd) ?? e.date_debut;
    res.push({ ...e, score: 0, raisons: [], minutes, minutesMax, zone: 'proche', exceptionnel: false, cercle: cercle(e.pays), avis: d.avis.get(e.id) ?? null, prochaine });
  }
  return res.sort((a, b) => a.prochaine.localeCompare(b.prochaine)).slice(0, max);
}
/** Événements enregistrés (signet), tous à venir, quels que soient le trajet, les filtres et les réglages (tests à
 *  l'aveugle du 01/12/2026 : « il y a Écartés dans la colonne mais pas Enregistrés »). Un événement déjà classé garde
 *  ses raisons et son trajet ; un autre (sorti des sujets depuis, ou masqué par un réglage) est repris tel quel. */
export function enregistres(d: Donnees, p: Profil, classes: Trie[]): Trie[] {
  const parId = new Map(classes.map(e => [e.id, e]));
  const depart = p.depart_lat != null && p.depart_lon != null ? { lat: p.depart_lat, lon: p.depart_lon } : null;
  const ajd = aujourdhui();
  const res: Trie[] = [];
  for (const { e } of d.prep) {
    const a = d.avis.get(e.id);
    if (a !== 'interesse' && a !== 'jyvais') continue;
    const deja = parId.get(e.id);
    if (deja) { res.push(deja); continue; }
    const { minutes, minutesMax } = trajetDe(d, p, e, depart);
    const prochaine = e.seances.find(s => s >= ajd) ?? e.date_debut;
    res.push({ ...e, score: 0, raisons: [], minutes, minutesMax, zone: 'proche', exceptionnel: false, cercle: cercle(e.pays), avis: a, prochaine });
  }
  return res.sort((x, y) => x.prochaine.localeCompare(y.prochaine));
}
/** Classe les événements. En mode « relâché », rien n'est retiré pour le type, le format, la gratuité, l'écart ou la
 *  distance : chaque événement porte alors les motifs qui l'auraient masqué (agenda jamais vide, compteurs justes). */
export function classer(d: Donnees, p: Profil, sujets0: Sujet[], opts: Options = {}, generalConnu?: Map<string, boolean>, nombresConnus?: Map<string, number>): Trie[] {
  const sujets = sujets0.map(s => avecTraductions(d, s));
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
  // Langues que la personne lit sans doute : français, anglais et celle de l'interface.
  const lues = new Set(['fr', 'en', p.langue]);

  const resultat: Trie[] = [];
  for (const { e, champs } of d.prep) {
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
    const suiviesIci = p.suivies.filter(nm => nomPresent(e.intervenants, nm));
    if (!suiviesIci.length && eviter.some(m => dans(tout, m))) continue;
    // Personne à éviter : intervenants, mais aussi titre et résumé (« Par Bruno Boidin, professeur… », P6).
    if (p.evitees.some(nm => nomPresent(e.intervenants, nm) || nomPresent(`${e.titre} ${e.resume}`, nm))) continue;

    const raisons: Raison[] = [];
    let score = 0;
    for (const nm of suiviesIci) { raisons.push({ genre: 'personne', libelle: nm }); score += 10; }
    let faibles = 0, forts = 0, domaineVu = false, synonymeTitre = false;
    for (const s of sujets) {
      const m = correspond(s, champs);
      if (!m) continue;
      raisons.push({ genre: 'mot', libelle: s.mot, terme: m.terme, ou: m.ou, ...(s.domaine ? { domaine: true } : {}), ...(m.proche ? { proche: true } : {}) });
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
      score += (plein ? 4 : 2) * (general.get(s.mot) ? 0.4 : 1) * (m.partiel ? 0.75 : 1) * (m.proche ? 0.5 : 1) * (s.domaine ? 0.5 : 1);
      if (s.domaine) domaineVu = true;
      // Un sujet courant (plus de 6 événements dans l'agenda) trouvé seulement dans le résumé, les mots-clés de la source ou
      // par des mots épars du titre (« plateformes participatives » et le mot-clé « numérique » pour « plateformes
      // numériques ») : indice faible. Un sujet trouvé en entier dans le titre, ou un sujet rare trouvé en entier : indice fort.
      // Exception : un synonyme dans un titre de la langue de la personne (« plateformes en ligne » pour « plateformes
      // numériques » : une thèse de sémiologie du direct pour une juriste du travail, T7) reste faible ; une traduction
      // (« storia orale » dans un titre italien) reste forte.
      else if (m.ou === 'titre' && !m.partiel && (normaliser(m.terme) === normaliser(s.mot) || (e.langue ?? 'fr') !== p.langue) || !m.partiel && (nombres.get(s.mot) ?? 0) <= 6) forts++;
      else { faibles++; if (m.ou === 'titre') synonymeTitre = true; }
    }
    // Tests à l'aveugle T6 et T7 (01/12/2026) : « droit comparé » envoyait une publiciste vers la procédure civile, le droit
    // international privé ou la procédure pénale internationale, et « plateformes numériques » une juriste du travail vers des
    // études kurdes ou le folklore numérisé. Quand la personne a déclaré ses domaines, un indice faible seul (sans autre sujet)
    // ne suffit que si l'événement relève aussi d'un de ses domaines : trouvé dans le texte, ou dans les étiquettes tirées du contenu.
    // Pour un synonyme ou des mots épars dans le titre, le grand champ du domaine suffit (« histoire » pour « Histoire contemporaine », « droit »
    // pour « Droit social ») : le séminaire « Histoire du travail » reste pour un historien du mouvement ouvrier.
    // Sans étiquettes (événement arrivé depuis le dernier passage d'étiquetage), seul le texte visible fait foi.
    const affinite = (ds: Sujet) => champs.etiquettes.trim() ? confirme(ds, champs) : ds.termes.some(t => dans(tout, t.n));
    const champ = (ds: Sujet) => synonymeTitre && ds.termes[0]?.porteurs[0] ? ` ${champs.etiquettes} ${champs.titre} ${champs.mots_cles} `.includes(' ' + ds.termes[0].porteurs[0] + ' ') : false;
    if (faibles === 1 && !forts && !domaineVu && !suiviesIci.length && contexteDomaine && !domainesIci.some(ds => affinite(ds) || champ(ds))) score = 0;
    let parPont = false;
    if (score < 2 && p.curiosite > 0) {
      const pt = pontDans(d, champs);
      if (pt) {
        raisons.splice(0, raisons.length, { genre: 'pont', libelle: pt.equivalent, source: pt.mot_source, discipline: pt.discipline });
        score = 2; parPont = true;
      }
    }
    if (score < 2) continue;

    const { minutes, minutesMax } = trajetDe(d, p, e, depart);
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
    const visioLointaine = !e.en_ligne && e.visio === true && (minutes == null || (minutesMax ?? minutes) > p.temps_exception_min);
    if (langueEtrangere && visioLointaine && !tresPertinent && format !== 'visio') zone = 'loin';
    else if (e.en_ligne || (format !== 'sur_place' && e.visio === true)) zone = parPont ? 'ailleurs' : 'proche';
    else if (minutes == null) zone = 'sans_lieu';
    else if ((minutesMax ?? minutes) <= p.temps_max_min) zone = parPont ? 'ailleurs' : 'proche';
    else if ((minutesMax ?? minutes) <= p.temps_exception_min) { zone = tresPertinent ? 'proche' : 'loin'; exceptionnel = true; }
    else if (tresPertinent) zone = 'loin';
    else if (opts.relache) { zone = 'loin'; motifs.push('trajet'); }
    else continue;

    const prochaine = e.seances.find(s => s >= ajd) ?? e.date_debut;
    resultat.push({ ...e, score, raisons, minutes, minutesMax, zone, exceptionnel, cercle: cercle(e.pays), avis: valeurAvis, prochaine, ...(opts.relache ? { motifs } : {}) });
  }
  // R17 (30/11/2026) : un doublon a le même jour, le même titre en entier ET le même endroit (ville, sinon point arrondi
  // à 10 km environ, sinon lieu). Avant, deux « Research Colloquium » du même jour dans deux universités se fondaient en un,
  // et celui de la ville de la personne pouvait disparaître. Les vrais doublons entre sources sont déjà fusionnés à l'import.
  // « Genève » et « Genève - Suisse » sont la même ville (tests à l'aveugle T6 : la même conférence deux fois).
  const ouEst = (r: Trie) => normaliser((r.ville || '').split(/\s+[-–(,]\s*|,/)[0]) || (r.lat != null && r.lon != null ? `${Number(r.lat).toFixed(1)},${Number(r.lon).toFixed(1)}` : normaliser(r.lieu || ''));
  const vus = new Set<string>();
  const sansDoublon = resultat.filter(r => {
    const k = r.date_debut + '|' + normaliser(r.titre) + '|' + ouEst(r);
    if (vus.has(k)) return false; vus.add(k); return true;
  });
  resultat.splice(0, resultat.length, ...sansDoublon);
  const ailleursMax = opts.relache ? Infinity : p.curiosite === 2 ? 12 : p.curiosite === 1 ? 4 : 0;
  const ailleurs = new Set(resultat.filter(r => r.zone === 'ailleurs').sort((a, b) => b.score - a.score).slice(0, ailleursMax).map(r => r.id));
  return resultat.filter(r => r.zone !== 'ailleurs' || ailleurs.has(r.id)).sort((a, b) => a.prochaine.localeCompare(b.prochaine));
}

/** Un sujet qui correspond à plus de 12 % des événements est trop général. */
const seuilGeneral = (d: Donnees) => Math.max(6, d.prep.length * 0.12);
/** Nombre d'événements de l'agenda qu'un sujet trouve (même correspondance que la liste). */
const nombreDe = (d: Donnees, s: Sujet) => d.prep.filter(x => correspond(s, x.champs)).length;
const estGeneral = (d: Donnees, s: Sujet) => nombreDe(d, s) > seuilGeneral(d);
/** Le premier pont gardé dont l'équivalent figure dans le titre, le résumé ou les mots-clés. */
function pontDans(d: Donnees, ch: Champs) {
  for (const pt of d.ponts) {
    const t = normaliser(pt.equivalent);
    if (dans(ch.titre, t) || dans(ch.resume, t) || dans(ch.mots_cles, t)) return pt;
  }
  return null;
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
    res.push({ ...construireSujet(x), domaine: true });
  }
  return res;
}

/** Les sujets enregistrés de la personne et ses domaines, tels que le tri les emploie. */
export async function sujetsDuTri(c: pg.PoolClient, p: Profil) {
  const sujets = await sujetsDe(c, p.user_id);
  return { sujets, domaines: domainesDe(p.discipline, sujets.map(s => s.mot)) };
}

/** R43 (30/11/2026) : `d` déjà chargé (recherche faite sur la même page) évite de relire une seconde fois avis et ponts. */
export async function trier(c: pg.PoolClient, p: Profil, opts: Options = {}, d?: Donnees) {
  const donnees = d ?? await chargerDonnees(c, p);
  const { sujets, domaines } = await sujetsDuTri(c, p);
  return classer(donnees, p, [...sujets, ...domaines], opts);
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
export function compterDetail(d: Donnees, p: Profil, sujets: Sujet[], domaines: Sujet[] = [], generalConnu?: Map<string, boolean>) {
  const tous = [...sujets, ...domaines];
  const base = classer(d, p, tous, {}, generalConnu);
  const visibles = new Set(base.map(e => e.id));
  const relache = classer(d, p, tous, { relache: true }, generalConnu);
  const comptes: CompteSujet[] = sujets.map(s => {
    const a = { mot: s.mot, liste: 0, loin: 0, masques: 0, motifs: {} as Partial<Record<Motif, number>> };
    const avec = (e: Trie) => e.raisons.some(r => r.genre === 'mot' && r.libelle === s.mot);
    // Même répartition que la page Agenda (dansLaListe).
    for (const e of base) if (avec(e)) dansLaListe(e) ? a.liste++ : a.loin++;
    for (const e of relache) if (!visibles.has(e.id) && avec(e)) {
      a.masques++;
      for (const m of e.motifs ?? []) a.motifs[m] = (a.motifs[m] ?? 0) + 1;
    }
    return a;
  });
  return { comptes, base };
}

/** Termes voisins d'un sujet qui ne trouve rien, pris dans les DONNÉES RÉELLES (mots-clés des sources et mots du sujet
 *  lui-même), jamais inventés par un modèle. Chacun est compté par la même correspondance que la liste. */
const TROP_LARGES = new Set(['france', 'etat', 'etats', 'europe', 'monde', 'juif', 'juifs', 'juive', 'ocean', 'mer', 'histoire', 'societe',
  'politique', 'science', 'sciences', 'recherche', 'culture', 'patrimoine', 'conference', 'conferences', 'seminaire', 'colloque', 'ia', 'sante',
  'droit', 'art', 'arts', 'nature', 'environnement', 'education', 'femmes', 'hommes', 'ville', 'villes', 'territoire', 'territoires']);
export function voisins(d: Donnees, p: Profil, s: Sujet, deja: string[], domaines: Sujet[] = [], max = 3) {
  const memeFamille = (a: string, b: string) => {
    const ra = racine(a), rb = racine(b);
    if (ra === rb) return true;
    let k = 0; while (k < ra.length && k < rb.length && ra[k] === rb[k]) k++;
    return k >= 6;
  };
  const cles = [...new Set(s.termes.flatMap(t => t.forts.length ? t.forts : t.porteurs))].filter(m => m.length > 3);
  if (!cles.length) return [];
  const exclus = new Set([...deja, s.mot].map(normaliser));
  const candidats = new Map<string, { brut: string; proximite: number; freq: number }>();
  const ajouter = (brut: string, proximite: number) => {
    const n = normaliser(brut);
    if (n.length < 4 || exclus.has(n) || n.split(' ').length > 4) return;
    if (/^[a-z0-9]+(-[a-z0-9]+)+$/.test(String(brut).trim())) return;   // identifiant de rubrique, pas un mot (P1, P2)
    if (!n.includes(' ') && TROP_LARGES.has(n)) return;                    // « France », « État », « juif », « ocean » (P2, P4)
    const porteurs = porteursDe(n);
    if (!porteurs.length || porteurs.every(m => GENERIQUES.has(m))) return;
    const x = candidats.get(n);
    if (x) { x.freq++; x.proximite = Math.max(x.proximite, proximite); } else candidats.set(n, { brut, proximite, freq: 1 });
  };
  // Les mots du sujet lui-même, tels que la personne les a écrits (« montagne » pour « géographie de la montagne »).
  const motsBruts = s.mot.split(/[\s'’\-]+/).filter(w => w.length > 3);
  for (const w of motsBruts) if (cles.some(k => memeFamille(normaliser(w), k)) && !GENERIQUES.has(normaliser(w))) ajouter(w.toLocaleLowerCase('fr'), 2);
  // Les mots-clés des sources qui partagent un mot avec le sujet ou ses équivalents.
  for (const { e } of d.prep) for (const th of e.themes) {
    const commun = porteursDe(normaliser(th)).filter(m => cles.some(k => memeFamille(m, k))).length;
    if (commun) ajouter(th, commun);
  }
  // Tri grossier d'abord (correspondance seule, sans réglages), puis compte exact pour les meilleurs.
  // Le même objet Sujet sert aux deux étapes, pour que la mémoire de correspond() évite de tout recomparer.
  const tries = [...candidats.values()].sort((a, b) => b.proximite - a.proximite || b.freq - a.freq).slice(0, 30)
    .map(c => ({ brut: c.brut, sj: construireSujet(c.brut) }))
    .filter(c => d.prep.some(x => correspond(c.sj, x.champs))).slice(0, 8);
  if (!tries.length) return [];
  // R20 (30/11/2026) : le compteur en direct refaisait, pour chaque candidat, deux classements complets de l'agenda
  // (environ 80 par requête pour 5 sujets rares). Même résultat, bien moins de travail : un événement n'entre dans la
  // liste que par une personne suivie, un domaine, un pont ou le candidat lui-même. Ce « fond » est calculé une fois ;
  // chaque candidat ne classe que ses propres événements plus ce fond, dans l'ordre d'origine (le dédoublonnage garde
  // ainsi le même exemplaire), avec le seuil « trop général » mesuré sur TOUS les événements.
  const fond = new Set(d.prep.filter(x => p.suivies.some(nm => nomPresent(x.e.intervenants, nm))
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
let cacheIntervenants: { le: number; lignes: { mots: string[]; fin: string }[] } | null = null;
/** Les noms suivis : combien d'événements (à venir et passés) les citent parmi les intervenants. */
export async function compterNoms(c: pg.PoolClient, noms: string[]) {
  if (!noms.length) return [];
  if (!cacheIntervenants || Date.now() - cacheIntervenants.le > 600_000) {
    const rows = (await c.query(`select intervenants, to_char(coalesce(date_fin, date_debut),'YYYY-MM-DD') fin from evenements where not masque and intervenants <> ''`)).rows as { intervenants: string; fin: string }[];
    cacheIntervenants = { le: Date.now(), lignes: rows.map(r => ({ mots: normaliser(r.intervenants).split(' '), fin: r.fin })) };
  }
  const ajd = aujourdhui();
  const lignes = cacheIntervenants.lignes;
  return noms.map(nom => {
    if (nomTropVague(nom)) return { nom, vague: true, avenir: 0, passes: 0 };
    const trouves = lignes.filter(r => nomDansMots(r.mots, nom));
    const avenir = trouves.filter(r => r.fin >= ajd).length;
    return { nom, vague: false, avenir, passes: trouves.length - avenir };
  });
}

/** Nombre d'événements à venir que chaque sujet et chaque nom suivi trouvent (réglages). */
export async function compteurs(c: pg.PoolClient, p: Profil) {
  const d = await chargerDonnees(c, p);
  const { sujets, domaines } = await sujetsDuTri(c, p);
  const comptes = compterSujets(d, p, sujets, domaines);
  return {
    sujets: Object.fromEntries(comptes.map(x => [x.mot, x])),
    voisins: Object.fromEntries(sujets.filter((s, i) => comptes[i].liste + comptes[i].loin === 0).map(s => [s.mot, voisins(d, p, s, p.mots, domaines)])),
    noms: Object.fromEntries((await compterNoms(c, p.suivies)).map(x => [x.nom, x])),
    total: d.prep.length,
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
