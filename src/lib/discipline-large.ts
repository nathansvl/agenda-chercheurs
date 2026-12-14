// Domaine repris comme sujet (15/12/2026). Constat : des inscrits ont rempli leur domaine (« Economic history », « Droit »)
// et aucun sujet ; l'agenda se remplit par les sujets, il restait vide. À l'écran des sujets (accueil et réglages), chaque
// domaine est donc proposé comme sujet : coché d'office s'il est précis, proposé sans être coché s'il est trop large.
//
// Critère « trop large », simple et mesurable : le domaine, normalisé (minuscules, sans accents ni ponctuation), est un nom
// de discipline de la table écrite à la main src/data/disciplines-openalex.json (cinq langues), ET il tient en un seul mot
// (« droit », « histoire », « sociologie », « law », « geschichte ») ou la table le range au niveau d'un champ entier
// (codes OpenAlex en x00 : « sciences humaines et sociales », « computer science »). « Droit public », « Economic history »
// ou un domaine absent de la table (« égyptologie ») restent précis.
import table from '../data/disciplines-openalex.json';

export const normaliserDomaine = (s: string) => String(s || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
  .replace(/[’']/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

const LARGES = new Set(Object.entries(table as Record<string, unknown>)
  .filter(([k, v]) => k !== '_' && Array.isArray(v) && (!k.includes(' ') || (v as number[]).every(c => c % 100 === 0)))
  .map(([k]) => k));

/** Liste des noms normalisés jugés trop larges, envoyée au navigateur (public/profil.js). */
export const domainesLarges = () => [...LARGES];

export const domaineLarge = (s: string) => LARGES.has(normaliserDomaine(s));
