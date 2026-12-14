// Jugement de pertinence des sorties du Var par IA, mis en commun (10/12/2026, P1 de la passe 2 à l'aveugle du Var ; même
// architecture que les chercheurs, ETAT-DE-L-ART.md « Jugement de pertinence (Var) »). Un modèle a jugé chaque paire
// (centre d'intérêt du catalogue, sortie) : « P » pour vous, « V » voisin, « H » sans rapport, avec une raison courte.
// Rien de personnel : la clé est un code du catalogue (src/data/var-thematiques.json), le même pour tous.
//
// Ce module :
//  - présélectionne les paires à juger (règles du tri élargies : thèmes, synonymes et termes du lexique trouvés dans le
//    texte, même thème de second niveau), utilisé par collecte/var-juger.ts ;
//  - lit les jugements pour le site : l'instantané du Var (champ jugements, [code, id, P|V|H, raison, '']) ; en local, avant
//    que la migration 055 soit appliquée, le mémo de la première passe (VAR_JUGEMENTS_FICHIER=travail/var-jugements-memo.json).
//    VAR_JUGEMENTS=off coupe tout (le tri retombe sur les règles seules).
import fs from 'node:fs';
import path from 'node:path';
import lex from '../data/var-lexique.json';
import { NOEUDS, NOEUD, normaliser, sousDe, domainesDuType } from './var-themes';

export type Verdict = 'P' | 'V' | 'H';
/** Jugements d'une sortie : code de l'intérêt -> [verdict, raison]. */
export type JugementsSortie = Record<string, [Verdict, string]>;

// ---------------------------------------------------------------- présélection
type Lex = { codes: string[]; termes: [string, number[], string][] };
let TERMES: Map<string, string[]> | null = null;
function termes() {
  if (TERMES) return TERMES;
  const F = lex as unknown as Lex;
  TERMES = new Map();
  for (const [t, c] of F.termes) {
    const k = normaliser(t);
    if (k.length < 4) continue;
    const l = TERMES.get(k) ?? [];
    for (const i of c) if (!l.includes(F.codes[i])) l.push(F.codes[i]);
    TERMES.set(k, l);
  }
  return TERMES;
}
const ngrammes = (t: string) => {
  const m = t.split(' '); const r = new Set<string>();
  for (let n = 1; n <= 4; n++) for (let i = 0; i + n <= m.length; i++) r.add(m.slice(i, i + n).join(' '));
  return r;
};
export type SortieACandidater = { id: string; titre: string; type?: string; resume?: string; phrase?: string; themes: string[] };
/** Codes du catalogue évoqués par le texte d'une sortie : synonymes de la taxonomie et termes du lexique (mot entier). Large
 *  exprès : le juge écarte ensuite les faux amis (« Marin », « soirée »). */
export function codesDuTexte(s: SortieACandidater): Set<string> {
  const t = normaliser([s.titre, s.phrase ?? '', s.resume ?? ''].join(' . '));
  const r = new Set<string>();
  for (const n of NOEUDS) if (n.un.test(t) && n.motifs.some(m => m.test(t))) r.add(n.code);
  const T = termes();
  for (const g of ngrammes(t)) T.get(g)?.forEach(c => r.add(c));
  return r;
}
/** Second niveau d'un code (« musique.jazz.manouche » -> « musique.jazz »), le domaine pour un domaine. */
const theme2 = (c: string) => c.split('.').slice(0, 2).join('.');
/** La sortie est-elle candidate pour l'intérêt ? Tout ce que les règles du tri rapprochent (thème de la sortie sous l'intérêt
 *  ou parent précis, type du domaine pour une sortie sans thème), plus le texte qui évoque l'intérêt, plus, pour un
 *  sous-thème, les sorties de son thème (« DJ set » voit les sorties « Techno et house » et « Électro et DJ »). Mesuré le
 *  10/12/2026 sur 591 sorties et 389 intérêts : règles seules 3 565 paires, élargies 9 338 (le domaine entier en ferait
 *  22 901). */
export function estCandidate(code: string, s: SortieACandidater, texte: Set<string>): boolean {
  const n = NOEUD.get(code);
  if (!n) return false;
  const t2 = theme2(code);
  if (s.themes.some(t => sousDe(t, code) || sousDe(code, t) || (n.niveau > 1 && sousDe(t, t2)))) return true;
  if ([...texte].some(c => sousDe(c, code))) return true;
  return n.niveau === 1 && !s.themes.length && domainesDuType(s.type).includes(code);
}
/** Toutes les paires à juger (intérêt, sortie), groupées par intérêt. */
export function pairesAJuger(sorties: SortieACandidater[]): Map<string, SortieACandidater[]> {
  const textes = sorties.map(codesDuTexte);
  const m = new Map<string, SortieACandidater[]>();
  for (const n of NOEUDS) {
    const l = sorties.filter((s, i) => estCandidate(n.code, s, textes[i]));
    if (l.length) m.set(n.code, l);
  }
  return m;
}

// ---------------------------------------------------------------- lecture pour le site
export type LigneJugement = [string, string, string, string, string];
const L: Record<string, Verdict> = { P: 'P', V: 'V', H: 'H', pertinent: 'P', voisin: 'V', hors_sujet: 'H' };
/** Jugements rangés par sortie, depuis les lignes de l'instantané (ou du mémo). */
export function parSortie(lignes: Iterable<LigneJugement>): Map<string, JugementsSortie> {
  const m = new Map<string, JugementsSortie>();
  for (const [code, id, v, r] of lignes) {
    const verdict = L[v];
    if (verdict && code.startsWith('t:')) { const k = code.slice(2); if (!LIBRES.has(k)) LIBRES.set(k, new Map()); LIBRES.get(k)!.set(id, [verdict, r ?? '']); continue; }
    if (!verdict || !NOEUD.has(code)) continue;
    const j = m.get(id) ?? {};
    j[code] = [verdict, r ?? ''];
    m.set(id, j);
  }
  return m;
}
/** Mémo de la première passe (collecte/var-juger.ts --max) : { "code|id": { v, r, h, le } }. */
export function lignesDuMemo(memo: Record<string, { v: string; r: string }>): LigneJugement[] {
  return Object.entries(memo).map(([k, x]) => { const i = k.indexOf('|'); return [k.slice(0, i), k.slice(i + 1), x.v, x.r, '']; });
}
/** Intérêts libres jugés (11/12/2026, src/lib/var-libres.ts, migration 057) : clé normalisée -> (id de sortie ->
 *  [verdict, raison]). Remplie par l'instantané (lignes « t:clé ») et, pour les textes jugés depuis, par la base. */
export const LIBRES = new Map<string, Map<string, [Verdict, string]>>();
export function poserLibre(cle: string, res: Iterable<[string, Verdict, string]>) { LIBRES.set(cle, new Map([...res].map(([id, v, r]) => [id, [v, r]]))); }
let memoLu: { f: string; m: Map<string, JugementsSortie> } | null = null;
/** Jugements à appliquer : ceux de l'instantané, sinon (développement, migration non appliquée) le mémo désigné par
 *  VAR_JUGEMENTS_FICHIER. Vide si VAR_JUGEMENTS=off. */
export function jugementsDuSite(inst: { jugements?: LigneJugement[] } | null): Map<string, JugementsSortie> {
  if (process.env.VAR_JUGEMENTS === 'off') return new Map();
  if (inst?.jugements?.length) return parSortie(inst.jugements);
  const f = process.env.VAR_JUGEMENTS_FICHIER;
  if (!f) return new Map();
  const abs = path.resolve(process.cwd(), f);
  if (memoLu?.f === abs) return memoLu.m;
  try {
    memoLu = { f: abs, m: parSortie(lignesDuMemo(JSON.parse(fs.readFileSync(abs, 'utf8')))) };
    console.log(`[var-jugements] mémo ${f} : ${memoLu.m.size} sorties jugées`);
  } catch (e) {
    console.log(`[var-jugements] mémo ${f} illisible (${(e as Error).message.slice(0, 80)})`);
    memoLu = { f: abs, m: new Map() };
  }
  return memoLu.m;
}
