// Lexique des centres d'intérêt du Var (09/12/2026, demande de Nathan : « rentre en un maximum en autocomplétion »).
// La taxonomie (src/data/var-thematiques.json, 389 nœuds) reste le squelette du tri ; ce lexique de 50 000 termes
// (src/data/var-lexique.json : Wikidata, ROME, NAF, lexique des chercheurs ; construit par collecte/var-lexique/) sert à
// l'autocomplétion du profil et rattache chaque terme à un ou deux nœuds. Rien n'est lu dans Neon.
import lex from '../data/var-lexique.json';
import syn from '../data/var-synonymes.json';
import { normaliser, NOEUDS, NOEUD, chemin, type Noeud } from './var-themes';

// Synonymes écrits à la main (src/data/var-synonymes.json, 10/12/2026, P6) : expression normalisée vers codes.
const SYNONYMES: [string, string[]][] = Object.entries(syn as Record<string, string | string[]>)
  .filter(([k, v]) => k !== '_note' && Array.isArray(v)).map(([k, v]) => [normaliser(k), (v as string[]).filter(c => NOEUD.has(c))]);
/** Terme du lexique hors de propos pour des sorties (tests W1 à W7, 10/12/2026, P6) : les métiers et secteurs (ROME,
 *  NAF : « gardien de phare », « plongeur en restauration », « correcteur en langues »), les termes rangés seulement sous
 *  le monde professionnel, et le vocabulaire médical (« apnée du sommeil », « secret médical »). */
const horsSujet = (x: TermeLex) => x.s === 'r' || x.s === 'n'
  || x.codes.includes('pro') || (x.codes.length > 0 && x.codes.every(c => c.startsWith('pro.') || c === 'sciences.medecine'))
  || (x.s === 'c' && /\b(?:medic|clinique|patholog|syndrome|sommeil|therapeut|chirurg|hospital|soins?\b)/.test(x.k));

export type SourceLex = 'w' | 'r' | 'n' | 'c';
export type TermeLex = { t: string; codes: string[]; s: SourceLex; k: string };
type Fichier = { codes: string[]; termes: [string, number[], SourceLex][]; par: Record<string, number> };
const F = lex as unknown as Fichier;
export const NOMS_SOURCES: Record<SourceLex, string> = { w: 'Wikidata', r: 'ROME (France Travail)', n: 'NAF (Insee)', c: 'Lexique des chercheurs' };
export const COMPTES_SOURCES = F.par;

// Index construit au premier appel (mesuré : environ 0,1 s pour 50 000 termes), puis gardé par l'instance.
let termes: TermeLex[] | null = null;
let exact: Map<string, TermeLex> | null = null;
function indexer() {
  if (termes) return termes;
  termes = F.termes.map(([t, c, s]) => ({ t, codes: c.map(i => F.codes[i]), s, k: normaliser(t) }));
  exact = new Map();
  for (const x of termes) if (!exact.has(x.k)) exact.set(x.k, x);
  return termes;
}
/** Codes de la taxonomie d'un terme du lexique, par sa forme exacte (accents et majuscules ignorés). */
export function codesDuTerme(terme: string): string[] {
  indexer();
  return exact!.get(normaliser(terme))?.codes ?? [];
}

export type Proposition = { t: string; genre: 'theme' | 'lexique' | 'texte'; code?: string; codes?: string[]; chemin?: string; n?: number; source?: string };
/** Rang d'une correspondance : 0 identique, 1 début de l'expression, 2 début d'un mot, sinon -1. Tous les mots tapés
 *  doivent commencer un mot du terme (« jazz man » trouve « jazz manouche »). */
function rang(k: string, q: string, mots: string[]) {
  if (k === q) return 0;
  if (k.startsWith(q)) return 1;
  const km = k.split(' ');
  return mots.every(w => km.some(x => x.startsWith(w))) ? 2 : -1;
}
const singulier = (w: string) => w.length > 3 && /[sx]$/.test(w) ? w.slice(0, -1) : w;
/** Chaque mot tapé est-il un mot entier du terme (au pluriel près) ? « indie » est entier dans « indie folk », pas dans
 *  « pop indienne ». */
const entier = (k: string, mots: string[]) => { const km = k.split(' ').map(singulier); return mots.every(w => km.includes(singulier(w))); };
/** Meilleur rang sur le texte tapé et sur sa forme au singulier (« baleines » trouve « baleine »). */
function rangSouple(k: string, q: string, mots: string[], q1: string, mots1: string[]) {
  const a = rang(k, q, mots), b = q1 === q ? -1 : rang(k, q1, mots1);
  return a < 0 ? b : b < 0 ? a : Math.min(a, b);
}
/** Nœuds de la taxonomie et termes du lexique qui correspondent au texte tapé, sans compte de sorties.
 *  Rapports des testeurs V1 à V7 (09/12/2026) :
 *  - le lexique des chercheurs (source « c ») ne sort que s'il n'y a presque rien d'autre : « formation » proposait
 *    « formation des mots » et « formation et évolution des galaxies » à qui cherchait une formation ;
 *  - un mot tapé en entier écarte les termes où il n'est que le début d'un autre mot : « indie » ne propose plus « pop
 *    indienne » ni « théâtre indien » dès qu'il existe « indie folk » ;
 *  - un terme du lexique identique à un synonyme de la taxonomie mais rangé sous un autre thème s'efface : « festival », rangé par
 *    erreur sous la gastronomie dans le lexique, ne passe plus devant les festivals de musique ;
 *  - le pluriel tapé trouve le singulier (« baleines »). */
export function chercherInterets(qBrut: string, n = 40): { noeuds: (Noeud & { r: number; par: string })[]; termes: (TermeLex & { r: number })[] } {
  const q = normaliser(qBrut).slice(0, 60);
  if (q.length < 2) return { noeuds: [], termes: [] };
  const mots = q.split(' ');
  const mots1 = mots.map(singulier), q1 = mots1.join(' ');
  const noeuds: (Noeud & { r: number; par: string; e: boolean })[] = [];
  const synonymes = new Map<string, Set<string>>();
  for (const x of NOEUDS) {
    let best = 9, par = '', e = false;
    for (const s0 of x.syn) {
      const s = normaliser(s0.replace(/\*$/, ''));
      const r = rangSouple(s, q, mots, q1, mots1);
      if (r >= 0 && r < best) { best = r; par = s0.replace(/\*$/, ''); }
      if (r >= 0 && entier(s, mots)) e = true;
      if (r === 0) synonymes.set(s, (synonymes.get(s) ?? new Set()).add(x.code));
    }
    if (best < 9) noeuds.push({ ...x, r: best, par: normaliser(par) === normaliser(x.nom) ? '' : par, e });
  }
  // Synonymes écrits à la main : identiques ou début de l'expression, ils passent devant (rang -1 pour une expression
  // identique, 0 pour un début), un code déjà trouvé prend le meilleur rang.
  for (const [k, codes] of SYNONYMES) {
    const r = k === q || k === q1 ? -1 : k.startsWith(q) || (q1 !== q && k.startsWith(q1)) ? 0 : 9;
    if (r === 9) continue;
    codes.forEach((c, i) => {
      const deja = noeuds.find(x => x.code === c);
      const ri = r + i * 0.01;
      if (deja) { if (ri < deja.r) { deja.r = ri; deja.e = true; } }
      else noeuds.push({ ...NOEUD.get(c)!, r: ri, par: k, e: true });
    });
  }
  const trouves: (TermeLex & { r: number; e: boolean })[] = [];
  for (const x of indexer()) {
    if (!x.k.includes(mots1[0])) continue;
    const r = rangSouple(x.k, q, mots, q1, mots1);
    const syn = synonymes.get(x.k);
    // Effacé seulement s'il est rangé ailleurs que le thème dont il est synonyme (« kitesurf » reste, rangé sous la glisse).
    if (r >= 0 && !horsSujet(x) && !(syn && !x.codes.some(c => syn.has(c)))) trouves.push({ ...x, r, e: entier(x.k, mots) });
  }
  // Un mot de 5 lettres ou plus, sans doute tapé en entier : parmi les termes du lexique, on garde ceux qui le contiennent
  // en entier, s'il y en a. Plus court, c'est un début (« kite » doit trouver « kitesurf ») ; les thèmes restent tous.
  // Un thème qui porte exactement le mot tapé (« vin », « phare ») : seuls restent les thèmes et termes où le mot est
  // entier (« Vinaigrette », « Vinci », « Vintage » s'effacent devant « Vin et œnologie »).
  const exact = noeuds.some(x => x.r <= 0);
  const garderEntiers = (exact || mots[mots.length - 1].length >= 5) && trouves.some(x => x.e);
  const nx = exact ? noeuds.filter(x => x.e) : noeuds;
  let tx = garderEntiers || exact ? trouves.filter(x => x.e) : trouves;
  if (nx.length + tx.filter(x => x.s !== 'c').length >= 3) tx = tx.filter(x => x.s !== 'c');
  // Terme rangé seulement sous « Sciences et techniques » (« formation des mots », « formation et évolution des
  // galaxies ») : écarté quand le texte tapé trouve déjà un thème hors des sciences.
  const savant = (x: TermeLex) => x.codes.length > 0 && x.codes.every(c => c === 'sciences' || c.startsWith('sciences.'));
  if (nx.some(x => x.domaine !== 'sciences')) tx = tx.filter(x => !savant(x));
  // Plusieurs mots sans rien trouver (« conférence océan ») : on cherche le dernier mot porteur seul, celui qui précise
  // (« atelier poterie », « spectacle jeunesse »).
  const porteur = mots.filter(w => w.length >= 3).pop();
  if (!nx.length && !tx.length && mots.length > 1 && porteur) return chercherInterets(porteur, n);
  nx.sort((a, b) => a.r - b.r || b.niveau - a.niveau || a.nom.length - b.nom.length);
  // Sources grand public d'abord (Wikidata, puis métiers et secteurs, puis savant), puis les termes courts.
  const ordre: Record<SourceLex, number> = { w: 0, r: 1, n: 1, c: 2 };
  tx.sort((a, b) => a.r - b.r || ordre[a.s] - ordre[b.s] || a.t.length - b.t.length);
  return { noeuds: nx.slice(0, n).map(({ e: _e, ...x }) => x), termes: tx.slice(0, n * 3).map(({ e: _e, ...x }) => x) };
}
export { chemin };
