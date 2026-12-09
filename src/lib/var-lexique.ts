// Lexique des centres d'intérêt du Var (09/12/2026, demande de Nathan : « rentre en un maximum en autocomplétion »).
// La taxonomie (src/data/var-thematiques.json, 389 nœuds) reste le squelette du tri ; ce lexique de 50 000 termes
// (src/data/var-lexique.json : Wikidata, ROME, NAF, lexique des chercheurs ; construit par collecte/var-lexique/) sert à
// l'autocomplétion du profil et rattache chaque terme à un ou deux nœuds. Rien n'est lu dans Neon.
import lex from '../data/var-lexique.json';
import { normaliser, NOEUDS, chemin, type Noeud } from './var-themes';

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
/** Nœuds de la taxonomie et termes du lexique qui correspondent au texte tapé, sans compte de sorties. */
export function chercherInterets(qBrut: string, n = 40): { noeuds: (Noeud & { r: number; par: string })[]; termes: (TermeLex & { r: number })[] } {
  const q = normaliser(qBrut).slice(0, 60);
  if (q.length < 2) return { noeuds: [], termes: [] };
  const mots = q.split(' ');
  const noeuds: (Noeud & { r: number; par: string })[] = [];
  for (const x of NOEUDS) {
    let best = 9, par = '';
    for (const s of x.syn) { const r = rang(normaliser(s.replace(/\*$/, '')), q, mots); if (r >= 0 && r < best) { best = r; par = s.replace(/\*$/, ''); } }
    if (best < 9) noeuds.push({ ...x, r: best, par: normaliser(par) === normaliser(x.nom) ? '' : par });
  }
  noeuds.sort((a, b) => a.r - b.r || b.niveau - a.niveau || a.nom.length - b.nom.length);
  const trouves: (TermeLex & { r: number })[] = [];
  for (const x of indexer()) {
    if (!x.k.includes(mots[0])) continue;
    const r = rang(x.k, q, mots);
    if (r >= 0) trouves.push({ ...x, r });
  }
  // Sources grand public d'abord (Wikidata, puis métiers et secteurs, puis savant), puis les termes courts.
  const ordre: Record<SourceLex, number> = { w: 0, r: 1, n: 1, c: 2 };
  trouves.sort((a, b) => a.r - b.r || ordre[a.s] - ordre[b.s] || a.t.length - b.t.length);
  return { noeuds: noeuds.slice(0, n), termes: trouves.slice(0, n * 3) };
}
export { chemin };
