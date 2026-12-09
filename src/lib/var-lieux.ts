// Lieux de départ du Var : villes, villages ET lieux-dits (09/12/2026, retour de Nathan R3). Liste précalculée par
// collecte/var-lieux.py (communes de geo.api.gouv.fr pour le Var et les départements voisins, lieux-dits du Var de la Base
// Adresse Nationale ; Licence Ouverte 2.0), embarquée dans src/data/lieux-var.json : 4 117 lieux, 292 Ko. Aucun appel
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
  const p = chercherLieux(q, 2);
  return p.length === 1 ? p[0] : null;
}
