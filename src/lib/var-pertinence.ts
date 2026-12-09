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
// Le moteur des chercheurs (src/lib/tri.ts) n'est pas réutilisé : ses sujets sont des intitulés savants traduits et pesés,
// ici ce sont des mots courants qu'une taxonomie et un lexique couvrent. Correspondance simple et lisible.
import { NOEUD, normaliser, sousDe, domainesDuType, chercherNoeuds } from './var-themes';
import { codesDuTerme } from './var-lexique';

export const POINTS = { passionTitre: 3, passionTheme: 3, passionTexte: 2, interetFin: 3, interetDomaine: 2, interetGenerique: 1, interetParent: 1, domaineType: 1, enfants: 1,
  sansEnfants: -2, toutPetit: -1, autreMoment: -1 } as const;
/** Thèmes de saison communs à beaucoup de sorties : ils ne suffisent pas à dire « pour vous » à qui a choisi un domaine. */
export const GENERIQUES = ['fetes.noel', 'fetes.village', 'fetes.festival', 'terroir.noel', 'terroir.producteurs', 'terroir.foires', 'famille'];
/** Un thème générique, ou un domaine nu sur une fête ou un marché (« musique » sur un marché de Noël avec un concert). */
const generique = (code: string, type?: string) => code === 'fetes' || code === 'terroir' || GENERIQUES.some(g => sousDe(code, g))
  || (NOEUD.get(code)?.niveau === 1 && (type === 'marche' || type === 'fete') && !domainesDuType(type).includes(code));
export const POIDS_PERTINENCE = 20;
export const TRAJET_INCONNU = 30;

export type Personne = { interets: string[]; passions: string[]; enfants: boolean | null; ages?: string[]; moments?: string[] };
export type SortiePourScore = { titre: string; resume?: string; type?: string; themes: string[]; public?: string; ages?: [number | null, number | null] | null; trajet: number | null;
  heure?: string; prix?: string; gratuit?: boolean | null; moment?: string };
export type Score = { p: number; cle: number; pourquoi: string[] };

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

/** Pertinence, clé de tri et raisons (« jazz manouche », « avec vos enfants ») d'une sortie pour une personne. */
export function scoreSortie(s: SortiePourScore, q: Personne): Score {
  const pourquoi: string[] = [];
  let p = 0;
  const titre = normaliser(s.titre), texte = normaliser(s.resume ?? '');
  for (const passion of q.passions) {
    const r = motif(passion);
    const viaTheme = themesDePassion(passion).some(c => s.themes.some(t => sousDe(t, c)));
    let pts = 0;
    if (r && r.test(titre)) pts = POINTS.passionTitre;
    else if (viaTheme) pts = POINTS.passionTheme;
    else if (r && r.test(texte)) pts = POINTS.passionTexte;
    if (pts) { p += pts; pourquoi.push(passion.trim().toLowerCase()); }
  }
  for (const i of q.interets) {
    const n = NOEUD.get(i);
    if (!n) continue;
    // Domaine choisi avec des précisions (« Sport », puis « Course à pied et trail ») : une sortie d'une autre branche du
    // domaine (un match de rugby) est une correspondance faible ; le domaine nu ou la branche précisée restent pleins.
    const precisions = n.niveau === 1 ? q.interets.filter(x => x !== i && sousDe(x, i)) : [];
    const autreBranche = (t: string) => precisions.length > 0 && t !== i && !precisions.some(x => sousDe(t, x) || sousDe(x, t));
    const faible = (t: string) => generique(t, s.type) || autreBranche(t);
    const touches = s.themes.filter(t => sousDe(t, i));
    const fin = n.niveau > 1 ? touches[0] : touches.find(t => !faible(t)) ?? touches[0];
    const parent = !fin && n.niveau > 1 ? s.themes.find(t => sousDe(i, t) && (NOEUD.get(t)?.niveau ?? 1) > 1) : undefined;
    if (fin && n.niveau > 1) { p += POINTS.interetFin; pourquoi.push(nomDe(i)); }
    else if (fin && !faible(fin)) { p += POINTS.interetDomaine; pourquoi.push(nomDe(fin)); }
    else if (fin) p += POINTS.interetGenerique;
    else if (parent) p += POINTS.interetParent;
    else if (n.niveau === 1 && !s.themes.length && domainesDuType(s.type).includes(i)) p += POINTS.domaineType;
  }
  if (q.enfants && s.public === 'enfants' && agesRecoupent(q.ages, s.ages)) { p += POINTS.enfants; pourquoi.push('avec vos enfants'); }
  if (q.enfants === false && s.public === 'enfants') p += POINTS.sansEnfants;
  // Libre seulement le soir (ou seulement en journée) : une sortie à l'autre moment descend d'un point (rapport V4).
  if (q.moments?.length === 1 && s.moment && s.moment !== q.moments[0]) p += POINTS.autreMoment;
  if (q.enfants && q.ages?.includes('0-3')) {
    const h = Number(/^(\d{1,2})/.exec(s.heure ?? '')?.[1] ?? NaN);
    const euros = Math.min(...[...(s.prix ?? '').matchAll(/(\d+)(?:[.,]\d+)?\s*(?:€|euros?)/gi)].map(m => Number(m[1])));
    if (h >= 19) p += POINTS.toutPetit;
    if (s.gratuit !== true && euros >= 20 && euros < Infinity) p += POINTS.toutPetit;
    if (s.type === 'sport' && s.public !== 'enfants') p += POINTS.toutPetit;
  }
  const vus = new Set<string>();
  const raisons = pourquoi.filter(x => !vus.has(x) && !!vus.add(x));
  return { p, cle: POIDS_PERTINENCE * p - (s.trajet ?? TRAJET_INCONNU), pourquoi: raisons };
}

/** Au-delà d'une heure de route depuis le lieu de départ, une sortie passe après toutes les autres, quelle que soit sa
 *  pertinence (09/12/2026, rapports V2 et V5 : le pied de page promet « moins d'une heure », la liste montrait des sorties
 *  à 95 min devant des sorties proches). Elle reste visible : rien n'est caché par la distance (retour R2 de Nathan). */
export const PLAFOND_TRAJET = 60;
export const loin = (s: { trajet: number | null }) => s.trajet != null && s.trajet > PLAFOND_TRAJET;
/** Classe des sorties : à moins d'une heure d'abord, puis la clé la plus haute, puis l'heure. Garde le score sur chaque sortie. */
export function classer<T extends SortiePourScore & { heure?: string }>(l: T[], q: Personne): (T & { score: Score })[] {
  return l.map(s => ({ ...s, score: scoreSortie(s, q) }))
    .sort((a, b) => Number(loin(a)) - Number(loin(b)) || b.score.cle - a.score.cle || (a.heure || '99').localeCompare(b.heure || '99'));
}
/** La personne a-t-elle dit quelque chose qui oriente le tri ? Sinon on parle de « programme général ». */
export const aDesInterets = (q: Personne) => q.interets.length > 0 || q.passions.length > 0 || q.enfants === true;
