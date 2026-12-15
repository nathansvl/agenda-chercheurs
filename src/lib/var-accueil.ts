// Données du mur d'intérêts de l'accueil du Var (14/12/2026, choix de Nathan du 11/12 : O3 « Le mur qui s'enchaîne », avec
// les portes de O1, le champ de O2, les ponts de O4 et O5 et l'aperçu de O6 ; ETAT-DE-L-ART.md, « Accueil à intérêts
// précis (Var) », candidat 2). Tout ce que le mur enchaîne au toucher est calculé ici, une fois, depuis l'instantané du
// Var (sorties à venir, cooccurrences, voisins par le sens, noms réels), puis embarqué dans la page : aucun aller-retour
// réseau entre deux touchers. Seule l'autocomplétion du lexique (50 000 termes) reste au serveur (/var/interets).
// Rien de personnel ici : les mêmes données pour tout le monde (le lieu de départ ne change que le compte des sorties).
import { NOEUDS, NOEUD, DOMAINES, normaliser, emojiDe } from './var-themes';
import { sortiesVar, aujourdhuiParis } from './var-sorties';
import { instantaneMemePerime } from './instantane';
import { themesDePassion } from './var-pertinence';
import type { Depart } from './var-trajets';
// Règle du comptage partagée avec la page (14/12/2026) : le même fichier est embarqué tel quel dans le mur d'intérêts.
import './var-precis.js';
const VarPrecis = (globalThis as unknown as { VarPrecis: { MIN: number; nombre: (i: string[], p: string[]) => number } }).VarPrecis;

/** Minimum d'intérêts précis (décision de Nathan du 11/12/2026). Un minimum, pas un plafond : le profil en garde 70. */
export const MIN_PRECIS: number = VarPrecis.MIN;

/** Un intérêt compte s'il est précis : thème ou sous-thème, terme du lexique, texte libre. Les 24 domaines ne comptent pas.
 *  Le comptage lui-même vient de var-precis.js, la fonction qu'emploie aussi la page. */
export const estDomaine = (code: string) => NOEUD.get(code)?.niveau === 1;
export const nombrePrecis = (p: { interets: string[]; passions: string[] }) =>
  VarPrecis.nombre(p.interets.filter(c => NOEUD.has(c)), p.passions);
/** Profil à compléter (ancien profil, « Tout passer », domaines seuls) : moins de cinq intérêts précis. */
export const aCompleter = (p: { interets: string[]; passions: string[] }) => nombrePrecis(p) < MIN_PRECIS;

/** Termes trop généraux : nom, premier mot du nom ou synonyme d'un des 24 domaines -> code du domaine. Un terme qui nomme
 *  exactement un thème ou un sous-thème reste précis (« théâtre », « jazz », « randonnée »). */
export function termesGeneraux(): Record<string, string> {
  const precis = new Set<string>();
  for (const n of NOEUDS) if (n.niveau > 1) for (const s of n.syn) precis.add(normaliser(s.replace(/\*$/, '')));
  const r: Record<string, string> = {};
  for (const d of DOMAINES) {
    const t = [d.nom, normaliser(d.nom).split(' ')[0], ...d.syn].map(s => normaliser(String(s).replace(/\*$/, '')));
    for (const k of t) if (k.length >= 2 && !precis.has(k) && !(k in r)) r[k] = d.code;
  }
  return r;
}

/** Ligne d'une sortie pour le mur : [titre, ville, jour (AAAA-MM-JJ, '' si en continu), thèmes, lieu]. */
export type SortieMur = [string, string, string, string[], string];
export type DonneesMur = {
  v: 1;
  min: number;
  /** code -> [nom, émoji (hérité pour un sous-thème), nombre de sorties à venir, ancêtres compris] */
  n: Record<string, [string, string, number]>;
  dom: string[];
  general: Record<string, string>;
  co: Record<string, string[]>;
  sens: Record<string, string[]>;
  /** [nom, 'nom' | 'lieu', rangs des sorties dans `so`] */
  noms: [string, 'nom' | 'lieu', number[]][];
  so: SortieMur[];
};

const cache = new Map<string, { quand: number; d: DonneesMur }>();
/** Données du mur pour un départ (gardées 10 minutes par instance). */
export function donneesMur(depart?: Depart): DonneesMur {
  const k = depart ? depart.code + depart.nom : '';
  const c = cache.get(k);
  if (c && Date.now() - c.quand < 600_000) return c.d;
  const jour = aujourdhuiParis();
  const liste = sortiesVar(31, depart).liste;
  const compte = new Map<string, number>();
  for (const s of liste) {
    const vus = new Set<string>();
    for (const t of s.themes) { const p = t.split('.'); for (let j = 1; j <= p.length; j++) vus.add(p.slice(0, j).join('.')); }
    vus.forEach(x => compte.set(x, (compte.get(x) ?? 0) + 1));
  }
  const n: DonneesMur['n'] = {};
  for (const x of NOEUDS) n[x.code] = [x.nom, emojiDe(x.code), compte.get(x.code) ?? 0];
  const so: SortieMur[] = liste.map(s => [s.titre, s.ville, s.continu ? '' : (s.jours.find(j => j >= jour) ?? s.jours[0] ?? ''), s.themes, (s.lieuPrecis || s.lieu || '').split(',')[0].trim()]);
  const rang = new Map(liste.map((s, i) => [s.id, i]));
  const sug = instantaneMemePerime('var')?.suggestions;
  const noms: DonneesMur['noms'] = (sug?.noms ?? [])
    .map(([t, g, ids]) => [t, g, ids.map(id => rang.get(id)).filter((i): i is number => i != null)] as [string, 'nom' | 'lieu', number[]])
    .filter(x => x[2].length > 0);
  const d: DonneesMur = { v: 1, min: MIN_PRECIS, n, dom: DOMAINES.map(x => x.code), general: termesGeneraux(),
    co: sug?.co ?? {}, sens: sug?.sens ?? {}, noms, so };
  cache.set(k, { quand: Date.now(), d });
  return d;
}

/** Données des grands domaines en accordéon hors du mur (réglages, 15/12/2026) : noms, émojis et sorties à venir de chaque
 *  thème, mots trop généraux (« musique » ouvre son domaine), sans les sorties ni les suggestions. Le moteur du mur (public/var-mur-moteur.js) les lit telles quelles. */
export function donneesDomaines(depart?: Depart): DonneesMur {
  const d = donneesMur(depart);
  return { v: 1, min: d.min, n: d.n, dom: d.dom, general: d.general, co: {}, sens: {}, noms: [], so: [] };
}

/** Choix de départ du mur, depuis un profil : thèmes (code), domaines déjà cochés (ne comptent pas), passions (avec les
 *  codes du catalogue qu'elles désignent, pour l'aperçu). */
export type ChoixMur = { t: string; code?: string; codes?: string[]; passion?: boolean; domaine?: boolean };
export function choixDuProfil(p: { interets: string[]; passions: string[] }): ChoixMur[] {
  return [
    ...p.interets.filter(c => NOEUD.has(c)).map(c => ({ t: NOEUD.get(c)!.nom, code: c, ...(estDomaine(c) ? { domaine: true } : {}) })),
    ...p.passions.map(t => ({ t, passion: true, codes: themesDePassion(t) })),
  ];
}
