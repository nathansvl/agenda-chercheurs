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

// Statut tapé dans le domaine (18/12/2026). Constat : une inscrite a écrit « Doctorante en droit » dans le domaine ; le
// domaine étant repris en sujet, « Doctorante » est devenu un sujet et faisait remonter tout ce qui parle de doctorants.
// Un statut (doctorante, MCF, PhD student, post-doc…) n'est jamais un domaine : il est retiré en tête du domaine avant
// toute reprise en sujet (« Doctorante en droit » donne « droit », proposé comme domaine large ; « Doctorante » seule ne
// donne rien). La case Poste sert au statut. Source envoyée au navigateur (public/profil.js, T.dom_statut).
const F = "(?:[·.\\-]?e|\\(e\\))?";
const STATUTS = [
  `doctorant${F}`, `docteur${F}`, "ph\\.?\\s?d\\.?(?:\\s(?:student|candidate))?", "doctoral\\s(?:student|candidate|researcher)",
  `post[\\s-]?doc(?:torant${F})?`, `chercheu(?:r|se)${F}`, "researcher", `enseignant${F}(?:[\\s-]chercheu(?:r|se)${F})?`,
  "ma[iî]tre\\sde\\sconf[eé]rences?", "mcf", `professeur${F}`, "professor", "lecturer", "ater",
  `ing[eé]nieur${F}(?:\\sd[e'’]\\s?(?:recherche|[eé]tudes?))?`, `[eé]tudiant${F}`, "student", "master(?:\\s?[12])?", "m[12]",
  `charg[eé]${F}\\sde\\srecherches?`, "direct(?:eur|rice)\\sde\\srecherches?", "doktorand(?:in)?", "doctorand[oa]",
  "dottorand[oa]", "investigador(?:a)?", "ricercat(?:ore|rice)", `contractuel(?:le)?`, `th[eé]sard${F}`, "en\\sth[eè]se",
].join('|');
export const statutSource = `^\\s*(?:je\\s+suis\\s+|i\\s+am\\s+(?:an?\\s+)?)?(?:(?:${STATUTS})(?:[\\s,;:/–-]+|$))+(?:(?:en|in|de|du|des|of|à|im|di|d['’])\\s*)?`;
const STATUT = new RegExp(statutSource, 'iu');

/** Domaine sans le statut tapé en tête (« Doctorante en droit » → « droit » ; « MCF » → ""). */
export const sansStatut = (s: string) => String(s || '').replace(STATUT, '').trim();
