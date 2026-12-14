// Pertinence d'une sortie du Var pour une personne (09/12/2026, retours de Nathan : les intérêts deviennent la question
// centrale, chaque jour se classe par pertinence puis par proximité). Fonctions pures, sans base ni réseau.
//
// Un intérêt est un code de la taxonomie (src/data/var-thematiques.json, trois niveaux : « musique », « musique.jazz »,
// « musique.jazz.manouche »). Une passion est un terme du lexique ou un texte libre (« kitesurf », « Django Reinhardt ») :
// elle se rattache à la taxonomie par le lexique (src/data/var-lexique.json) ou par un nom ou synonyme exact de la
// taxonomie, et se cherche aussi telle quelle dans le titre et le descriptif.
//
// RÈGLE DE SCORE (la même dans le site, le mail et les tests ; note dans ETAT-DE-L-ART.md, « Thèmes et pertinence (Var) ») :
//   pertinence P = somme des points ci-dessous ; chaque intérêt et chaque passion compte une fois, pour son meilleur cas :
//     passion écrite dans le titre ................................................. 3
//     thème de la sortie égal à un thème de la passion, ou plus précis ............. 3
//     passion écrite dans le descriptif ............................................ 2
//     thème de la sortie égal à un intérêt choisi, ou plus précis (sortie « jazz manouche », intérêt « jazz ») :
//       intérêt de niveau thème ou sous-thème 3, intérêt de niveau domaine 2
//     thème de la sortie plus général que l'intérêt (sortie « jazz », intérêt « jazz manouche ») ........... 1
//     sortie sans thème dont le type relève d'un domaine choisi (un concert pour « Concerts et musique ») .. 1
//     sortie pour les enfants, quand la personne a dit venir avec des enfants
//       (et que les âges, s'ils sont connus des deux côtés, se recoupent) ........... 1
//   retraits (09/12/2026, rapports des testeurs V1 à V7) :
//     sortie pour les enfants, quand la personne a dit ne pas en avoir ......................................... -2
//     sortie en journée pour qui n'est libre que le soir, ou l'inverse ......................................... -1
//     avec un tout-petit (0-3 ans) : sortie qui finit tard (début à 19 h ou après), billet de 20 € ou plus, ou
//       épreuve sportive qui n'est pas pour les enfants ...................................................... -1 chacun
//     un intérêt de niveau domaine touché seulement par un thème générique (fête de Noël, marché, foire, fête de village,
//       domaine nu posé sur une fête ou un marché) ou par une autre branche que celles que la personne a précisées
//       (« Sport » et « Trail » choisis, match de rugby) vaut 1 au lieu de 2 : une vraie correspondance passe devant
//   « Pour vous » ne cite que les vraies correspondances : passion, intérêt précis, domaine touché par un thème qui n'est
//   pas générique, enfants. Un rapprochement par le seul type ou par un thème plus général que l'intérêt compte, sans
//   être affiché comme une raison.
//   clé de tri = 20 x P - minutes de route (30 si le trajet est inconnu) : un point de pertinence vaut 20 minutes de route,
//   donc une sortie qui touche une passion (P = 3) passe devant une sortie hors intérêts jusqu'à 60 min plus proche, et la
//   proximité départage les sorties d'égale pertinence. Sans aucun intérêt dit, tout vaut 0 et l'ordre est celui des
//   trajets.
// JUGEMENT PAR IA (10/12/2026, P1 de la passe 2 à l'aveugle) : pour chaque paire (intérêt, sortie) jugée par Haiku 5.5
// (src/lib/var-jugements.ts), « P » compte comme une vraie correspondance, « V » (voisin) 1 point, « H » 0, quels que
// soient les mots. Les règles ci-dessus ne servent plus qu'aux paires pas encore jugées.
// ORDRE : dans le temps de route d'abord ; puis tout sauf le rang du bas (sorties pour enfants quand on a dit « pas
// d'enfants », sorties à 18 h ou après pour qui n'est libre qu'en journée) ; puis « pour vous », voisins, le reste ; puis la
// clé ; puis l'heure.
// Le moteur des chercheurs (src/lib/tri.ts) n'est pas réutilisé : ses sujets sont des intitulés savants traduits et pesés,
// ici ce sont des mots courants qu'une taxonomie et un lexique couvrent. Correspondance simple et lisible.
import { NOEUD, normaliser, sousDe, domainesDuType, chercherNoeuds } from './var-themes';
import { codesDuTerme } from './var-lexique';
import { LIBRES } from './var-jugements';

export const POINTS = { passionTitre: 3, passionTheme: 3, passionTexte: 2, interetFin: 3, interetDomaine: 2, interetGenerique: 1, interetParent: 1, domaineType: 1, enfants: 1, voisin: 1,
  sansEnfants: -2, toutPetit: -1, autreMoment: -1 } as const;
/** Thèmes de saison communs à beaucoup de sorties : ils ne suffisent pas à dire « pour vous » à qui a choisi un domaine. */
export const GENERIQUES = ['fetes.noel', 'fetes.village', 'fetes.festival', 'terroir.noel', 'terroir.producteurs', 'terroir.foires', 'famille'];
/** Un thème générique, ou un domaine nu sur une fête ou un marché (« musique » sur un marché de Noël avec un concert). */
const generique = (code: string, type?: string) => code === 'fetes' || code === 'terroir' || GENERIQUES.some(g => sousDe(code, g))
  || (NOEUD.get(code)?.niveau === 1 && (type === 'marche' || type === 'fete') && !domainesDuType(type).includes(code));
export const POIDS_PERTINENCE = 20;
export const TRAJET_INCONNU = 30;

export type Personne = { interets: string[]; passions: string[]; enfants: boolean | null; ages?: string[]; moments?: string[]; trajetMax?: number };
export type SortiePourScore = { id?: string; titre: string; resume?: string; type?: string; themes: string[]; public?: string; ages?: [number | null, number | null] | null; trajet: number | null;
  heure?: string; prix?: string; gratuit?: boolean | null; moment?: string; jug?: Record<string, [string, string]>;
  /** Heure de fin « HH:MM » quand la source la donne (C6, 14/12/2026) ; sortie marquée pour les familles (C3). */
  h1?: string; enfants?: boolean };
export type Classe = 'pour' | 'voisin' | '';
/** p : points ; cle : clé de tri ; pourquoi : raisons dites ; classe : « pour vous », voisin ou rien ; bas : rang du bas
 *  (écarté à l'accueil) ; parCle : pour chaque filtre du panneau (« i:code », « t:passion »), P ou V (P7 du Var). */
export type Score = { p: number; cle: number; pourquoi: string[]; classe: Classe; bas: boolean; parCle: Record<string, 'P' | 'V'> };

/** Codes de la taxonomie qu'une passion désigne : terme du lexique, sinon nom ou synonyme exact de la taxonomie.
 *  « poterie » -> arts.metiers-art.ceramique ; « kitesurf » -> mer.glisse. */
const memo = new Map<string, string[]>();
export function themesDePassion(passion: string): string[] {
  const t = normaliser(passion);
  if (t.length < 3) return [];
  if (memo.has(t)) return memo.get(t)!;
  const r = themesDePassionSans(passion, t);
  if (memo.size > 5000) memo.clear();
  memo.set(t, r);
  return r;
}
function themesDePassionSans(passion: string, t: string): string[] {
  const exacts = chercherNoeuds(passion, 6).filter(x => normaliser(x.nom) === t || normaliser(x.par) === t).map(x => x.code);
  if (exacts.length) return exacts;
  // Un terme du lexique resté à son départ de domaine (« pro », « sciences ») ne dit pas assez : seulement le texte.
  return codesDuTerme(passion).filter(c => (NOEUD.get(c)?.niveau ?? 1) > 1);
}
/** La passion telle qu'elle se cherche dans un texte : mot entier, accents et majuscules ignorés, pluriel simple. */
const motif = (passion: string) => {
  const t = normaliser(passion);
  if (t.length < 3) return null;
  return new RegExp(`\\b${t.replace(/[+#&]/g, x => '\\' + x).replace(/\s+/g, '\\s+')}(?:s|x)?\\b`);
};

const ageDe = (a: string): [number, number] | null => {
  const m = /^(\d+)-(\d+)?$/.exec(a); return m ? [Number(m[1]), m[2] ? Number(m[2]) : 99] : null;
};
/** Les âges de la personne (« 0-3 », « 4-7 », « 8-12 », « 13- ») recoupent-ils ceux de la sortie ? Inconnu d'un côté : oui. */
export function agesRecoupent(agesPersonne: string[] | undefined, agesSortie: [number | null, number | null] | null | undefined) {
  if (!agesPersonne?.length || !agesSortie) return true;
  const [a, b] = [agesSortie[0] ?? 0, agesSortie[1] ?? 99];
  return agesPersonne.map(ageDe).some(x => x && x[0] <= b && a <= x[1]);
}

const nomDe = (code: string) => (NOEUD.get(code)?.nom ?? code).toLowerCase();

/** Heure de début en heures (« 20 h 30 » -> 20), NaN si inconnue. */
const heureDe = (h?: string) => Number(/^(\d{1,2})/.exec(h ?? '')?.[1] ?? NaN);
/** Fin en heures (« 23:30 » -> 23,5), NaN si inconnue. */
const finDe = (h1?: string) => { const m = /^(\d{1,2}):(\d{2})/.exec(h1 ?? ''); return m ? Number(m[1]) + Number(m[2]) / 60 : NaN; };
/** Sortie pour les enfants ou les familles (public « enfants », ou marquée « avec les enfants » par sa source). */
export const pourEnfants = (s: SortiePourScore) => s.public === 'enfants' || s.enfants === true;
/** Rang du bas (10/12/2026, P2 de la passe 2 à l'aveugle) : ce que la personne a écarté à l'accueil descend sous tout le
 *  reste, sans être caché.
 *  - « Pas d'enfants » : les sorties pour les enfants, et (C3 de la passe 3, 14/12/2026) celles pour les familles qui ne
 *    touchent aucun intérêt (« Journée d'animations à La Crau, maquillage et jeux » passait en tête du samedi).
 *  - Enfants d'un âge donné (C3) : une sortie pour enfants dont les âges ne recoupent pas les leurs (« dès 6 ans » pour un
 *    parent d'une enfant de 3 ans).
 *  - « En journée » seulement : ce qui commence à 18 h ou après, et (C6) ce qui commence l'après-midi et finit à 20 h ou
 *    plus tard (YA DEGUN, 17 h à 23 h 30, était 6e) ; un marché de 10 h à 20 h reste, on peut y aller à 14 h.
 *  - « En soirée » seulement (C6) : ce qui commence avant 17 h et finit avant 19 h (marché du lundi à 8 h).
 *  Les moments reçus sont ceux du jour de la sortie (src/lib/var-selection.ts : semaine ou week-end). */
export function auRangDuBas(s: SortiePourScore, q: Personne, pour = false): boolean {
  if (q.enfants === false && (s.public === 'enfants' || (s.enfants === true && !pour))) return true;
  if (q.enfants === true && q.ages?.length && pourEnfants(s) && s.ages && !agesRecoupent(q.ages, s.ages)) return true;
  const seul = q.moments?.length === 1 ? q.moments[0] : '';
  const h = heureDe(s.heure), f = finDe(s.h1);
  if (seul === 'journee') {
    if (Number.isFinite(h) ? h >= 18 || (h >= 16 && f >= 20) : s.moment === 'soir') return true;
  }
  if (seul === 'soir') {
    if (Number.isFinite(h) ? h < 17 && (!Number.isFinite(f) || f < 19) : s.moment === 'journee') return true;
  }
  return false;
}

/** Pertinence, clé de tri, classe et raisons (« jazz manouche », « avec vos enfants ») d'une sortie pour une personne.
 *  Jugement par IA d'abord (s.jug, src/lib/var-jugements.ts) : pour chaque intérêt, « P » pour vous compte plein, « V »
 *  voisin compte 1, « H » sans rapport compte 0 même si les mots se ressemblent (« Marin », « Soirée raclette ») ; une
 *  paire pas encore jugée retombe sur les règles par mots. */
export function scoreSortie(s: SortiePourScore, q: Personne): Score {
  const pourquoi: string[] = [];
  const parCle: Record<string, 'P' | 'V'> = {};
  const marquer = (cle: string, v: 'P' | 'V') => { if (parCle[cle] !== 'P') parCle[cle] = v; };
  let p = 0, pour = false, voisin = false;
  const titre = normaliser(s.titre), texte = normaliser(s.resume ?? '');
  for (const passion of q.passions) {
    const cle = 't:' + passion.toLowerCase();
    const r = motif(passion);
    const codes = themesDePassion(passion);
    // Intérêt libre jugé par Opus (11/12/2026, src/lib/var-libres.ts) : son verdict passe avant les mots.
    const libre = codes.length ? undefined : LIBRES.get(normaliser(passion).slice(0, 60).trim());
    const juges = libre ? [libre.get(s.id ?? '')?.[0] ?? 'H'] : s.jug ? codes.map(c => s.jug![c]?.[0]).filter(Boolean) : [];
    let pts = 0, v: 'P' | 'V' | '' = '';
    if (r && r.test(titre)) { pts = POINTS.passionTitre; v = 'P'; }
    else if (juges.length) {
      if (juges.includes('P')) { pts = POINTS.passionTheme; v = 'P'; }
      else if (juges.includes('V')) { pts = POINTS.voisin; v = 'V'; }
    } else if (codes.some(c => s.themes.some(t => sousDe(t, c)))) { pts = POINTS.passionTheme; v = 'P'; }
    else if (r && r.test(texte)) { pts = POINTS.passionTexte; v = 'P'; }
    if (!pts) continue;
    p += pts;
    if (v === 'P') { pour = true; pourquoi.push(passion.trim().toLowerCase()); marquer(cle, 'P'); }
    else { voisin = true; marquer(cle, 'V'); }
  }
  for (const i of q.interets) {
    const n = NOEUD.get(i);
    if (!n) continue;
    const cle = 'i:' + i;
    // Domaine choisi avec des précisions (« Sport », puis « Course à pied et trail ») : une sortie d'une autre branche du
    // domaine (un match de rugby) est une correspondance faible ; le domaine nu ou la branche précisée restent pleins.
    const precisions = n.niveau === 1 ? q.interets.filter(x => x !== i && sousDe(x, i)) : [];
    const j = s.jug?.[i];
    if (j) {
      // Jugé. Un domaine « pour vous » dont aucune précision choisie n'est touchée (rugby pour « Sport » + « Trail ») : voisin.
      const touchee = (x: string) => {
        const jx = s.jug?.[x]?.[0];
        return jx ? jx === 'P' || jx === 'V' : s.themes.some(t => sousDe(t, x));
      };
      const autre = j[0] === 'P' && precisions.length > 0 && !precisions.some(touchee);
      if (j[0] === 'P' && !autre) {
        p += n.niveau > 1 ? POINTS.interetFin : POINTS.interetDomaine;
        pour = true; marquer(cle, 'P');
        pourquoi.push(nomDe(n.niveau > 1 ? i : (s.themes.find(t => sousDe(t, i) && t !== i && !generique(t, s.type)) ?? i)));
      } else if (j[0] === 'V' || autre) { p += POINTS.voisin; voisin = true; marquer(cle, 'V'); }
      continue;
    }
    const autreBranche = (t: string) => precisions.length > 0 && t !== i && !precisions.some(x => sousDe(t, x) || sousDe(x, t));
    const faible = (t: string) => generique(t, s.type) || autreBranche(t);
    const touches = s.themes.filter(t => sousDe(t, i));
    const fin = n.niveau > 1 ? touches[0] : touches.find(t => !faible(t)) ?? touches[0];
    const parent = !fin && n.niveau > 1 ? s.themes.find(t => sousDe(i, t) && (NOEUD.get(t)?.niveau ?? 1) > 1) : undefined;
    if (fin && n.niveau > 1) { p += POINTS.interetFin; pourquoi.push(nomDe(i)); pour = true; marquer(cle, 'P'); }
    else if (fin && !faible(fin)) { p += POINTS.interetDomaine; pourquoi.push(nomDe(fin)); pour = true; marquer(cle, 'P'); }
    else if (fin) { p += POINTS.interetGenerique; voisin = true; marquer(cle, 'V'); }
    else if (parent) { p += POINTS.interetParent; voisin = true; marquer(cle, 'V'); }
    else if (n.niveau === 1 && !s.themes.length && domainesDuType(s.type).includes(i)) { p += POINTS.domaineType; voisin = true; marquer(cle, 'V'); }
  }
  if (q.enfants && s.public === 'enfants' && agesRecoupent(q.ages, s.ages)) { p += POINTS.enfants; pourquoi.push('avec vos enfants'); pour = true; }
  if (q.enfants === false && pourEnfants(s)) p += POINTS.sansEnfants;
  // Libre seulement le soir (ou seulement en journée) : une sortie à l'autre moment descend d'un point (rapport V4).
  if (q.moments?.length === 1 && s.moment && s.moment !== q.moments[0]) p += POINTS.autreMoment;
  if (q.enfants && q.ages?.includes('0-3')) {
    const h = heureDe(s.heure);
    const euros = Math.min(...[...(s.prix ?? '').matchAll(/(\d+)(?:[.,]\d+)?\s*(?:€|euros?)/gi)].map(m => Number(m[1])));
    if (h >= 19) p += POINTS.toutPetit;
    if (s.gratuit !== true && euros >= 20 && euros < Infinity) p += POINTS.toutPetit;
    if (s.type === 'sport' && s.public !== 'enfants') p += POINTS.toutPetit;
  }
  const vus = new Set<string>();
  const raisons = pourquoi.filter(x => !vus.has(x) && !!vus.add(x));
  const bas = auRangDuBas(s, q, pour);
  return { p, cle: POIDS_PERTINENCE * p - (s.trajet ?? TRAJET_INCONNU), pourquoi: raisons,
    classe: bas ? '' : pour ? 'pour' : voisin ? 'voisin' : '', bas, parCle };
}

/** Au-delà du temps de route choisi (1 h par défaut ; 20, 30 ou 45 min au choix depuis le 10/12/2026), une sortie passe
 *  après toutes les autres, quelle que soit sa pertinence (09/12/2026, rapports V2 et V5). */
export const PLAFOND_TRAJET = 60;
export const TRAJETS_MAX = [20, 30, 45, 60] as const;
export const loin = (s: { trajet: number | null }, max: number = PLAFOND_TRAJET) => s.trajet != null && s.trajet > max;
const RANG_CLASSE: Record<Classe, number> = { pour: 0, voisin: 1, '': 2 };
/** Classe des sorties : dans le temps de route d'abord, puis le rang du bas en dernier, puis « pour vous », voisins, le
 *  reste ; dans chaque classe la clé la plus haute, puis l'heure. Garde le score sur chaque sortie. */
// LOG14 (revue du 14/12/2026) : à égalité, l'heure brute h0 (« 09:00 ») et non l'heure dite (« 9 h », qui passait après « 14 h »).
const cleHeure = (s: { h0?: string; heure?: string }) => s.h0 || (s.heure ? s.heure.replace(/^(\d)\b/, '0$1') : '') || '99:99';
export function classer<T extends SortiePourScore & { heure?: string; h0?: string }>(l: T[], q: Personne): (T & { score: Score })[] {
  const max = q.trajetMax ?? PLAFOND_TRAJET;
  return l.map(s => ({ ...s, score: scoreSortie(s, q) }))
    .sort((a, b) => Number(loin(a, max)) - Number(loin(b, max)) || Number(a.score.bas) - Number(b.score.bas)
      || RANG_CLASSE[a.score.classe] - RANG_CLASSE[b.score.classe]
      || b.score.cle - a.score.cle || cleHeure(a).localeCompare(cleHeure(b)));
}
/** La personne a-t-elle dit quelque chose qui oriente le tri ? Sinon on parle de « programme général ». */
export const aDesInterets = (q: Personne) => q.interets.length > 0 || q.passions.length > 0 || q.enfants === true;
