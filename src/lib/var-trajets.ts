// Trajet d'une sortie du Var depuis la commune de chacun (09/12/2026 ; choix dans ETAT-DE-L-ART.md, « Trajets depuis la
// commune de chacun (Var) »). Lecture seule de deux fichiers de données embarqués : les 153 communes du Var et la matrice
// commune x lieu calculée à la collecte (collecte/var-matrice.ts, OSRM). Aucun appel réseau, aucune lecture de Neon.
// Un lieu absent de la matrice (arrivé depuis le dernier calcul) retombe sur l'estimation à la distance, signalée.
import communesJson from '../data/communes-var.json';
import matriceJson from '../data/var-trajets.json';
import { distanceKm, tempsEstime } from './lieux';

export type Commune = { code: string; nom: string; cp: string; lat: number; lon: number; pop: number };
export const COMMUNES = (communesJson as { communes: Commune[] }).communes;
export const HYERES = '83069';
const parCode = new Map(COMMUNES.map(c => [c.code, c]));
export const communeDe = (code: string | null | undefined) => parCode.get(code ?? '') ?? parCode.get(HYERES)!;

const sansAccent = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[-'’\s]+/g, ' ').trim();
/** Commune d'un nom tapé (« la seyne », « La Seyne-sur-Mer », « 83500 ») : exacte, puis seule commune qui commence ainsi. */
export function communeDuNom(t: string): Commune | null {
  const q = sansAccent(t ?? '');
  if (!q) return null;
  const exact = COMMUNES.find(c => sansAccent(c.nom) === q || c.cp === q || c.code === q);
  if (exact) return exact;
  const debut = COMMUNES.filter(c => sansAccent(c.nom).startsWith(q));
  return debut.length === 1 ? debut[0] : null;
}

type Matrice = { communes: string[]; lieux: Record<string, (number | null)[]>; lieuxTrain?: Record<string, (number | null)[]>; genere_le: string };
const M = matriceJson as unknown as Matrice;
/** 15/12/2026 (carte du départ, branche var-carte-depart) : la matrice vient du même calcul que la carte
 *  (collecte/var-carte/calculer.py). Avec le train, le temps d'une sortie est le plus court de la voiture et du train
 *  (voiture jusqu'à la gare, train, puis à pied) : la carte « voiture et train » et le tri disent alors la même chose.
 *  À trancher par Nathan ; sans le train, la carte ne doit dessiner que la voiture. */
export const AVEC_TRAIN = true;
const TEMPS = (AVEC_TRAIN && M.lieuxTrain) || M.lieux;
const colonne = new Map(M.communes.map((c, i) => [c, i]));
export const cleLieu = (lat: number, lon: number) => `${lat.toFixed(3)},${lon.toFixed(3)}`;

export type Trajet = { min: number; estime: boolean } | null;
/** Point de départ d'un visiteur (09/12/2026, R3) : une commune ou un lieu-dit choisi dans src/lib/var-lieux.ts.
 *  code : code INSEE de la commune (celle du lieu-dit pour un lieu-dit). */
export type Depart = { code: string; nom: string; commune: string; lat: number; lon: number; genre: 'c' | 'l' };
export const departDeCommune = (c: Commune): Depart => ({ code: c.code, nom: c.nom, commune: c.nom, lat: c.lat, lon: c.lon, genre: 'c' });
export const DEPART_DEFAUT: Depart = departDeCommune(parCode.get(HYERES)!);
/** Minutes de route depuis un départ vers un point, ou null si le point est inconnu.
 *  Commune de la matrice : sa colonne. Lieu-dit d'une commune de la matrice : la colonne de sa commune (quelques minutes
 *  d'écart au plus). Hors de la matrice (commune voisine du Var, sortie arrivée depuis le calcul) : estimation à la
 *  distance depuis le point lui-même, marquée « environ ». Accepte aussi un code INSEE seul (ancien appel). */
export function trajetDepuis(dep: Depart | string, lat: number | null | undefined, lon: number | null | undefined): Trajet {
  if (lat == null || lon == null) return null;
  const d = typeof dep === 'string' ? departDeCommune(communeDe(dep)) : dep;
  const i = colonne.get(d.code);
  const v = i == null ? undefined : TEMPS[cleLieu(lat, lon)]?.[i];
  if (v != null) return { min: v, estime: false };
  return { min: tempsEstime(distanceKm(d, { lat, lon }), 'voiture'), estime: true };
}

/** Trajet d'une sortie sans coordonnées (14/12/2026, C8 de la passe 3 du Var) : depuis Draguignan ou Brignoles, le Bain de
 *  Noël de Saint-Mandrier s'affichait sans temps de route et passait sous la limite de 45 min (un trajet inconnu n'était
 *  jamais filtré). On l'estime désormais depuis le centre de sa commune (« environ »). Rien si la commune est inconnue. */
export function trajetParVille(dep: Depart | string, ville: string | null | undefined): Trajet {
  const c = ville ? communeDuNom(ville.replace(/\s*\(.*\)\s*$/, '')) : null;
  if (!c) return null;
  const d = typeof dep === 'string' ? departDeCommune(communeDe(dep)) : dep;
  if (c.code === d.code) return { min: 0, estime: true };
  return { min: tempsEstime(distanceKm(d, c), 'voiture'), estime: true };
}

/** « La Seyne » pour « La Seyne-sur-Mer » dans une phrase courte : le nom entier reste dans les réglages. */
export const nomCourt = (nom: string) => nom.replace(/-(sur|les|lès|du|de|en)-.*$/i, '').replace(/-/g, ' ');
/** « de La Seyne », « du Lavandou », « des Arcs », « d'Hyères » */
export function depuisNom(nom: string) {
  const n = nomCourt(nom);
  if (/^Le /.test(n)) return 'du ' + n.slice(3);
  if (/^Les /.test(n)) return 'des ' + n.slice(4);
  return /^[aeiouyhâéèêîôAEIOUYHÉÈ]/.test(n) ? "d'" + n : 'de ' + n;
}
