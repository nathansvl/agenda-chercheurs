// Lieux de départ du Var : villes, villages ET lieux-dits (09/12/2026, retour de Nathan R3). Liste précalculée par
// collecte/var-lieux.py (communes de geo.api.gouv.fr pour le Var et les départements voisins, lieux-dits du Var de la Base
// Adresse Nationale, Licence Ouverte 2.0, sans les noms de voies ni d'équipements ; quartiers, hameaux et îles habitées
// d'OpenStreetMap, ODbL, depuis le 09/12/2026 : L'Ayguade manquait), embarquée dans src/data/lieux-var.json : 4 963
// lieux, 326 Ko. Un texte introuvable reçoit des noms proches (lieuxProches, « Vouliez-vous dire… ? »). Aucun appel
// réseau au moment de taper (l'API Adresse limite à 50 requêtes par seconde et par adresse IP, et le Var tient en mémoire).
// Choix dans ETAT-DE-L-ART.md, « Lieux de départ (Var) ».
import lieuxJson from '../data/lieux-var.json';

export type Lieu = { nom: string; commune: string; code: string; cp: string; lat: number; lon: number; genre: 'c' | 'l' };
type Brut = [string, string, string, string, number, number, 'c' | 'l'];
export const LIEUX: Lieu[] = (lieuxJson as unknown as { lieux: Brut[] }).lieux
  .map(([nom, commune, code, cp, lat, lon, genre]) => ({ nom, commune, code, cp, lat, lon, genre }));

export const simple = (t: string) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[-'’\s]+/g, ' ').replace(/^(?:le|la|les|l) /, '').trim();
const cles = LIEUX.map(l => ({ l, k: simple(l.nom), kc: simple(l.commune), mots: simple(l.nom).split(' ') }));

/** Libellé lisible : « Hyères (83400) », « Les Borrels, Hyères ». */
export const libelle = (l: Lieu) => l.genre === 'c' ? `${l.nom} (${l.cp})` : `${l.nom}, ${l.commune}`;

/** Lieux qui commencent par le texte tapé (nom entier ou un de ses mots), communes du Var d'abord, puis lieux-dits du Var,
 *  puis communes voisines. « 83400 » donne les communes de ce code postal. */
export function chercherLieux(q: string, n = 8): Lieu[] {
  const t = simple(q);
  if (t.length < 2) return [];
  const rang = (x: typeof cles[number]) => {
    const debut = x.k === t ? 0 : x.k.startsWith(t) ? 1 : x.mots.some(m => m.startsWith(t)) ? 2 : (x.l.cp.startsWith(t) && x.l.genre === 'c') ? 1 : 9;
    if (debut === 9) return 99;
    const groupe = x.l.code.startsWith('83') ? (x.l.genre === 'c' ? 0 : 1) : 2;
    return groupe * 10 + debut;
  };
  return cles.map(x => ({ x, r: rang(x) })).filter(y => y.r < 99)
    .sort((a, b) => a.r - b.r || a.x.k.length - b.x.k.length || a.x.k.localeCompare(b.x.k)).slice(0, n).map(y => y.x.l);
}

/** Le lieu d'un texte envoyé sans script (« Hyères », « Les Borrels, Hyères », « 83400 ») : correspondance exacte d'abord,
 *  sinon la seule proposition, sinon rien. */
export function lieuDuTexte(q: string): Lieu | null {
  const t = simple(q);
  if (!t) return null;
  const exact = LIEUX.filter(l => simple(libelle(l)) === t || simple(l.nom) === t || (l.genre === 'c' && l.cp === t));
  const var83 = exact.filter(l => l.code.startsWith('83'));
  if (exact.length) return (var83.find(l => l.genre === 'c') ?? var83[0] ?? exact.find(l => l.genre === 'c') ?? exact[0]);
  // Une seule proposition, ou plusieurs lieux-dits de la même commune (« Les Borrels » : Premiers, Deuxièmes et
  // Troisièmes Borrels, à Hyères) : le trajet se compte depuis la commune, la première suffit.
  const p = chercherLieux(q, 8);
  return p.length === 1 || (p.length > 1 && p.length < 8 && p.every(l => l.genre === 'l' && l.code === p[0].code)) ? p[0] : null;
}

/** Distance d'édition (Levenshtein), arrêtée dès qu'elle dépasse `max` (renvoie alors max + 1). */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prec = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cour = [i];
    let mini = i;
    for (let j = 1; j <= b.length; j++) {
      cour[j] = Math.min(prec[j] + 1, cour[j - 1] + 1, prec[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cour[j] < mini) mini = cour[j];
    }
    if (mini > max) return max + 1;
    prec = cour;
  }
  return prec[b.length];
}

/** « Vouliez-vous dire… ? » : lieux de la liste au nom proche d'un texte introuvable (lettre oubliée, doublée ou
 *  changée : « porqerolles », « aiguade », « borels »), au plus `n`. Jamais un nom fabriqué ; rien sous 3 lettres.
 *  Écart toléré : 1 lettre jusqu'à 5, 2 jusqu'à 9, 3 au-delà. Le texte est comparé au nom entier, à son début (texte
 *  tronqué, une lettre de pénalité) et à chacun de ses mots de 4 lettres ou plus (« levant » pour « Île du Levant »). */
export function lieuxProches(q: string, n = 3): Lieu[] {
  const t = simple(String(q ?? '').replace(/\(.*?\)/g, '').replace(/,.*$/, ''));
  if (t.length < 3) return [];
  const max = t.length <= 5 ? 1 : t.length <= 9 ? 2 : 3;
  const trouves: { l: Lieu; d: number; r: number; k: string }[] = [];
  for (const x of cles) {
    let d = distance(t, x.k, max);
    if (d > 0 && t.length >= 5 && x.k.length > t.length) d = Math.min(d, distance(t, x.k.slice(0, t.length), max) + 1);
    if (d > 0 && !t.includes(' ')) for (const m of x.mots) if (m.length >= 4) d = Math.min(d, distance(t, m, max));
    if (d <= max) trouves.push({ l: x.l, d, r: x.l.code.startsWith('83') ? (x.l.genre === 'c' ? 0 : 1) : 2, k: x.k });
  }
  const vus = new Set<string>();
  return trouves.sort((a, b) => a.d - b.d || a.r - b.r || a.k.length - b.k.length || a.k.localeCompare(b.k))
    .filter(y => { const c = libelle(y.l); if (vus.has(c)) return false; vus.add(c); return true; })
    .slice(0, n).map(y => y.l);
}
