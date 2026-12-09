// Taxonomie des sorties du Var et étiquetage par règles (09/12/2026 ; demande de Nathan : beaucoup de catégories et de
// thèmes, professionnels compris, pour que chacun cherche vraiment ce qu'il veut). Choix dans ETAT-DE-L-ART.md,
// « Thèmes et pertinence (Var) ».
//
// La taxonomie vit dans un fichier de données versionné, src/data/var-thematiques.json : trois niveaux (domaine > thème >
// sous-thème, code complet « musique.jazz.manouche »), avec des synonymes pour chaque entrée. On l'enrichit sans toucher au
// code. Ici : lecture, parenté des codes, et étiquetage d'une sortie par les synonymes trouvés dans son titre, ses
// catégories chez la source et son descriptif (themesParRegles). Quand aucun synonyme ne correspond, collecte/var-themes.ts
// rapproche la sortie de ses voisines par le sens (modèle local multilingual-e5-small, aucune API).
// Fonctions pures, sans dépendance réseau : le site, la collecte et les tests partagent ce fichier.
import taxo from '../data/var-thematiques.json' with { type: 'json' }; // attribut exigé par Node, qui importe ce fichier depuis collecte/var-importer.mjs

type Brut = { code: string; nom: string; syn: string[]; contexte?: boolean; types?: string[]; themes?: Brut[]; sous?: Brut[] };
export type Noeud = { code: string; nom: string; niveau: 1 | 2 | 3; parent: string | null; domaine: string; contexte: boolean;
  syn: string[]; motifs: RegExp[]; types: string[] };

/** Texte sans accents, en minuscules, ponctuation réduite à des espaces (l'apostrophe et le tiret aussi). */
export const normaliser = (t: string) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[’'`]/g, ' ').replace(/[^a-z0-9&+# ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Motif d'un synonyme : mots entiers, pluriel simple accepté sur le dernier mot ; « mot* » = tout mot qui commence ainsi. */
export function motifDe(s: string): RegExp | null {
  const prefixe = s.trim().endsWith('*');
  const t = normaliser(s.replace(/\*\s*$/, ''));
  if (!t) return null;
  const mots = t.split(' ').map(m => m.replace(/[+#&]/g, x => '\\' + x));
  return new RegExp(`\\b${mots.join('\\s+')}${prefixe ? '\\w*' : '(?:s|x)?'}\\b`);
}

export const NOEUDS: Noeud[] = [];
for (const d of (taxo as unknown as { domaines: Brut[] }).domaines) {
  const ajouter = (b: Brut, code: string, niveau: 1 | 2 | 3, parent: string | null, contexte: boolean) => {
    const syn = [b.nom, ...b.syn];
    NOEUDS.push({ code, nom: b.nom, niveau, parent, domaine: d.code, contexte: !!b.contexte || contexte, syn,
      motifs: syn.map(motifDe).filter((r): r is RegExp => !!r), types: d.types ?? [] });
  };
  ajouter(d, d.code, 1, null, false);
  for (const t of d.themes ?? []) {
    const ct = `${d.code}.${t.code}`;
    ajouter(t, ct, 2, d.code, false);
    for (const s of t.sous ?? []) ajouter(s, `${ct}.${s.code}`, 3, ct, !!t.contexte);
  }
}
export const NOEUD = new Map(NOEUDS.map(n => [n.code, n]));
export const DOMAINES = NOEUDS.filter(n => n.niveau === 1);
export const enfantsDe = (code: string) => NOEUDS.filter(n => n.parent === code);
/** « musique.jazz.manouche » -> [« musique », « musique.jazz », « musique.jazz.manouche »] */
export const ancetres = (code: string) => code.split('.').map((_, i, a) => a.slice(0, i + 1).join('.'));
/** Le code `a` est-il `b` ou un de ses descendants ? */
export const sousDe = (a: string, b: string) => a === b || a.startsWith(b + '.');
/** « Concerts et musique › Jazz › Jazz manouche » */
export const chemin = (code: string) => ancetres(code).map(c => NOEUD.get(c)?.nom ?? c).join(' › ');
/** Domaines dont relève un type de sortie de la collecte (concert, exposition...). */
export const domainesDuType = (type?: string) => DOMAINES.filter(d => d.types.includes(type ?? '')).map(d => d.code);
export const grandDuType = (type?: string) => domainesDuType(type)[0] ?? '';

export type Entree = { titre: string; type?: string; resume?: string; categories?: string[] };
/** Codes d'une sortie par les règles. Un synonyme du titre (3 points) ou des catégories (2) suffit ; dans le descriptif,
 *  il en faut deux du même nœud, ou un seul si le nœud relève du type de la sortie (un descriptif cite souvent ce que la
 *  sortie n'est pas : « après le concert, un repas »). Un nœud « contexte » (Noël, histoire, gastronomie...) ne passe que
 *  par le titre ou les catégories, ou s'il est seul. On garde les plus précis : un parent trouvé avec son enfant s'efface.
 *  Au plus 5 codes, les plus sûrs et les plus profonds d'abord. */
export function themesParRegles(e: Entree): string[] {
  const titre = normaliser(e.titre);
  const cats = normaliser((e.categories ?? []).filter(c => !c.startsWith('famille:')).join(' . '));
  const desc = normaliser(e.resume ?? '');
  const doms = domainesDuType(e.type);
  const trouves: [string, number, number][] = [];
  for (const n of NOEUDS) {
    let s = 0;
    if (n.motifs.some(r => r.test(titre))) s += 3;
    if (n.motifs.some(r => r.test(cats))) s += 2;
    const nDesc = n.motifs.filter(r => r.test(desc)).length;
    if (nDesc >= 2) s += 2; else if (nDesc === 1) s += doms.includes(n.domaine) ? 2 : 1;
    if (s >= 2) trouves.push([n.code, s, n.niveau]);
  }
  const garde = trouves.filter(([c, s]) => !NOEUD.get(c)!.contexte || s >= 3 || trouves.length === 1);
  const codes = garde.map(x => x[0]);
  const precis = garde.filter(([c]) => !codes.some(o => o !== c && o.startsWith(c + '.')));
  return precis.sort((a, b) => b[1] - a[1] || b[2] - a[2]).slice(0, 5).map(x => x[0]);
}

/** Recherche dans la taxonomie : nom ou synonyme qui commence par le texte tapé (ou dont un mot commence ainsi). */
export function chercherNoeuds(q: string, n = 10): { code: string; nom: string; chemin: string; par: string }[] {
  const t = normaliser(q);
  if (t.length < 2) return [];
  const res: { code: string; nom: string; chemin: string; par: string; r: number }[] = [];
  for (const x of NOEUDS) {
    let best = 99, par = '';
    for (const s of x.syn) {
      const k = normaliser(s.replace(/\*$/, ''));
      const r = k === t ? 0 : k.startsWith(t) ? 1 : k.split(' ').some(m => m.startsWith(t)) ? 2 : 99;
      if (r < best) { best = r; par = s.replace(/\*$/, ''); }
    }
    if (best < 99) res.push({ code: x.code, nom: x.nom, chemin: chemin(x.code), par: normaliser(par) === normaliser(x.nom) ? '' : par, r: best * 10 + x.niveau });
  }
  return res.sort((a, b) => a.r - b.r || a.nom.length - b.nom.length).slice(0, n).map(({ r: _r, ...x }) => x);
}

export type Public = { code: 'enfants' | 'tout' | 'adultes'; ageMin: number | null; ageMax: number | null };
/** Public d'une sortie : avec des enfants (âge si la source le donne), tout public par défaut, adultes si c'est dit. */
export function publicDe(e: Entree & { enfants?: boolean | null }): Public {
  const cats = (e.categories ?? []).filter(c => !c.startsWith('famille:')).join(' ');
  const t = normaliser([e.titre, cats, e.resume ?? ''].join(' . '));
  let ageMin: number | null = null, ageMax: number | null = null;
  const entre = /\b(?:de|des enfants de|pour les) (\d{1,2}) (?:a) (\d{1,2}) ans\b/.exec(t) ?? /\b(\d{1,2}) (\d{1,2}) ans\b/.exec(t);
  const des = /\b(?:des|a partir de|partir de|plus de) (\d{1,2}) ans\b/.exec(t);
  if (entre && Number(entre[1]) < Number(entre[2]) && Number(entre[2]) <= 18) { ageMin = Number(entre[1]); ageMax = Number(entre[2]); }
  else if (des) ageMin = Number(des[1]);
  const adultes = /\b(?:reserve aux adultes|public adulte|pour adultes|interdit aux moins de|deconseille aux moins de \d|18 ans et plus|majeurs)\b/.test(t)
    || (ageMin != null && ageMin >= 16);
  if (adultes) return { code: 'adultes', ageMin, ageMax: null };
  const enfants = !!e.enfants || (e.categories ?? []).includes('famille:enfants')
    || /\b(?:jeune public|enfants?|en famille|familles?|familial|bebes?|tout petits|maternelle|ados?|adolescents|kids|goute|pere noel)\b/.test(normaliser(e.titre + ' ' + cats))
    || /\b(?:jeune public|pour les enfants|des enfants|en famille|des \d ans|a partir de \d ans)\b/.test(t)
    || (ageMax != null && ageMax <= 14);
  return { code: enfants ? 'enfants' : 'tout', ageMin: enfants ? ageMin : null, ageMax: enfants ? ageMax : null };
}
