// Proximité de discipline pour le tri A2 (02/12/2026, choix de Nathan). Calcul hors ligne et gratuit, sur la hiérarchie
// OpenAlex (domaines, 26 champs, 252 sous-champs) et la co-attribution des sous-champs (collecte/proximite/construire.mjs,
// src/data/proximite-openalex.json). Le domaine déclaré d'un profil et les étiquettes d'un événement sont situés dans les
// sous-champs par une table écrite à la main (src/data/disciplines-openalex.json, cinq langues). Choix et mesures :
// ETAT-DE-L-ART.md, « Tri A2 ».
//
// Paliers (PALIERS, réglés sur les profils P1 à P5 de la mesure de référence) : même sous-champ ; proche (co-attribution
// d'au moins FORT) ; connexe (co-attribution d'au moins CONNEXE, ou même champ) ; lointain. Un événement qu'aucune étiquette ne situe, ou un profil sans domaine
// reconnu, reçoit une proximité neutre (INCONNUE) : on ne pénalise pas ce qu'on ne sait pas classer.
import table from '../data/disciplines-openalex.json';
import donnees from '../data/proximite-openalex.json';
import type { Evenement } from './tri';
// Même normalisation que tri.ts (copiée pour éviter une importation circulaire).
const normaliser = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

export const PALIERS = { meme: 1, champ: 0.85, connexe: 0.6, lointain: 0.3, inconnue: 0.75 };
/** Co-attribution : au-dessus de FORT, deux sous-champs sont « proches » (droit et science politique 0,18, droit et
 *  relations professionnelles 0,32) ; au-dessus de CONNEXE, « connexes » (droit et anthropologie 0,04, droit et économie
 *  0,08). Le champ OpenAlex seul ne suffit plus : « Social Sciences » range ensemble droit, éducation, géographie,
 *  anthropologie (mesuré sur P10 : des séminaires d'anthropologie multispécifique passaient pour du droit animal). */
export const FORT = 0.1;
export const CONNEXE = 0.01;

const TABLE = new Map<string, number[]>(Object.entries(table as Record<string, unknown>).filter(([k, v]) => k !== '_' && Array.isArray(v)) as [string, number[]][]);
const co = (donnees as { co: Record<string, Record<string, number>> }).co;
const sousChamps = (donnees as { sous_champs: { id: number; champ: number }[] }).sous_champs;
const parChamp = new Map<number, number[]>();
for (const s of sousChamps) { if (!parChamp.has(s.champ)) parChamp.set(s.champ, []); parChamp.get(s.champ)!.push(s.id); }
/** Une entrée de la table : un sous-champ (3308, Law), ou un champ entier (2700 : la médecine, tout le champ 27). */
const champDe = (id: number) => Math.floor(id / 100);
const estChamp = (id: number) => id % 100 === 0 && !sousChamps.some(s => s.id === id);
const generalReel = (id: number) => id % 100 === 0 && sousChamps.some(s => s.id === id);
const coAttr = (a: number, b: number) => Math.max(co[a]?.[b] ?? 0, co[b]?.[a] ?? 0);
const memoCo = new Map<string, number>();
/** Co-attribution entre deux entrées ; un champ entier vaut son sous-champ le plus lié. */
function lien(a: number, b: number): number {
  const k = a < b ? `${a}|${b}` : `${b}|${a}`;
  let v = memoCo.get(k);
  if (v === undefined) {
    const la = estChamp(a) ? parChamp.get(champDe(a)) ?? [] : [a], lb = estChamp(b) ? parChamp.get(champDe(b)) ?? [] : [b];
    v = 0; for (const x of la) for (const y of lb) v = Math.max(v, coAttr(x, y));
    memoCo.set(k, v);
  }
  return v;
}
/** Proximité de deux ensembles de sous-champs : le meilleur palier entre deux de leurs éléments. */
export function proximiteEntre(a: number[], b: number[]): number {
  if (!a.length || !b.length) return PALIERS.inconnue;
  let best = 0;
  for (const x of a) for (const y of b) {
    // Une rubrique générale (« sciences sociales », « humanities » : sous-champs « General ») ne situe presque rien : au
    // mieux connexe (mesuré sur P6 : « régulation » en économie, étiquetée « sciences sociales », passait pour du droit).
    const general = generalReel(x) || generalReel(y);
    // Un champ entier de la table (« biologie », « médecine ») contre un sous-champ du même champ : proche.
    const l = lien(x, y);
    const p = x === y && !general ? PALIERS.meme : general ? (champDe(x) === champDe(y) || l >= CONNEXE ? PALIERS.connexe : PALIERS.lointain)
      : (l >= FORT || (champDe(x) === champDe(y) && (estChamp(x) || estChamp(y)))) ? PALIERS.champ
      : (l >= CONNEXE || champDe(x) === champDe(y)) ? PALIERS.connexe : PALIERS.lointain;
    if (p > best) best = p;
    if (best === PALIERS.meme) return best;
  }
  return best;
}

/** Sous-champs d'un texte de discipline : la clé entière, sinon toutes les clés qu'il contient en mots entiers
 *  (« Droit de l'environnement » : Law et Management, Monitoring, Policy and Law ; « histoire environnementale » sa clé). */
const memoTexte = new Map<string, number[]>();
export function sousChampsDe(texte: string): number[] {
  const n = normaliser(texte);
  if (!n) return [];
  let r = memoTexte.get(n);
  if (r) return r;
  const exact = TABLE.get(n);
  if (exact) r = exact;
  else {
    const s = new Set<number>();
    const t = ` ${n} `;
    for (const [k, v] of TABLE) if (t.includes(` ${k} `)) v.forEach(x => s.add(x));
    r = [...s];
  }
  memoTexte.set(n, r);
  return r;
}
/** Sous-champs d'un profil (domaines déclarés, séparés par « ; »). */
export function sousChampsProfil(disciplines: string): number[] {
  return [...new Set(String(disciplines || '').split(/\s*;\s*|\n/).flatMap(sousChampsDe))];
}
/** Sous-champs d'un événement : ses étiquettes (tirées du contenu), disciplines et mots-clés de la source reconnus tels
 *  quels dans la table. Une rubrique générale (« Sciences humaines ») compte comme les autres. */
const memoEv = new WeakMap<Evenement, number[]>();
// 14/12/2026 (premier tri d'une instance, cadrage/lenteur-agenda) : les mêmes étiquettes reviennent sur des milliers
// d'événements ; chaque texte n'est normalisé et cherché dans la table qu'une fois (2,3 s sur 7,6 du premier classement).
const memoCle = new Map<string, number[] | null>();
const cleTable = (x: string) => {
  let v = memoCle.get(x);
  if (v === undefined) { if (memoCle.size > 50_000) memoCle.clear(); v = TABLE.get(normaliser(x)) ?? null; memoCle.set(x, v); }
  return v;
};
/** Sous-champs calculés au build (agenda préparé, etat-prepare.ts) : posés tels quels pour ces événements. */
export function amorcerSousChamps(evs: Evenement[], r: number[][]) { evs.forEach((e, i) => memoEv.set(e, r[i])); }
export function sousChampsEvenement(e: Evenement): number[] {
  let r = memoEv.get(e);
  if (r) return r;
  const s = new Set<number>();
  for (const x of [...(e.etiquettes ?? []), ...(e.disciplines ?? []), ...(e.themes ?? [])]) {
    const v = cleTable(x);
    if (v) v.forEach(y => s.add(y));
  }
  r = [...s];
  memoEv.set(e, r);
  return r;
}
