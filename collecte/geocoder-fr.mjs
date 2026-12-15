// Coordonnées d'une commune française (passe 3 des tests à l'aveugle, 01/12/2026, P3-17). Avant, la Base adresse nationale
// recevait le nom seul avec limit=1 : « Saint-Denis » donnait Saint-Denis de La Réunion (plus peuplée), et la MSH Paris Nord
// s'affichait « ≈ 15 h en avion ». Désormais :
//   1. un code postal écrit dans le lieu (« 93200 », « 75002 ») tranche : la commune est cherchée avec lui, et s'il contredit
//      la ville annoncée (« INHA, …, Paris, 75002 » rangé à « Saint-Denis » par la source), c'est le code postal qui gagne ;
//   2. sans code postal, parmi les communes du même nom, la métropole passe devant l'outre-mer, sauf si le texte nomme
//      l'outre-mer (Réunion, Moufia, Guadeloupe…) ; puis la plus peuplée ;
//   3. une « ville » qui est un nom de pays (« France ») ne donne aucun point (avant : la Martinique).
// Rien n'est inventé : sans commune trouvée, pas de coordonnées.
// 15/12/2026 (passe C2, E7) : la Sorbonne placée à Sorbon (Ardennes), le LIP6 à Salles (Gironde). Sans commune au nom exact,
// la Base adresse rendait la plus ressemblante avec un score de 0,8 ou plus (« Sorbonne » donne Sorbon, « Salle 105 » donne
// Salles). Désormais :
//   4. une réponse au nom inexact n'est gardée que si tous les mots du nom de la commune figurent dans la ville écrite
//      (« Lyon 7e » donne Lyon ; « Sorbonne » ne donne plus Sorbon) ;
//   5. quelques lieux savants très cités sans leur ville (Sorbonne, Jussieu, Campus Condorcet, INHA...) donnent leur commune ;
//   6. un point à plus de 50 km de la commune du code postal écrit dans le lieu est refusé : c'est le code postal qui gagne
//      (« Penser le maritime » au Havre, 76600, rangé à Caen par la source).
export const OUTRE_MER = /(r[ée]union|moufia|guadeloupe|martinique|guyane|mayotte|polyn[ée]sie|tahiti|nouvelle[- ]cal[ée]donie|noum[ée]a|pointe[- ][àa][- ]pitre|cayenne|fort[- ]de[- ]france|saint[- ]pierre[- ]et[- ]miquelon|wallis|outre[- ]mer|antilles)/i;
const PAYS = new Set(['france', 'french', 'frankreich', 'francia', 'metropole', 'en ligne', 'online', 'visio']);
const norm = s => String(s ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Salle, bâtiment, amphithéâtre ou adresse écrits à la place d'une ville. */
// LOG12 (revue du 14/12/2026) : sans limite de mot, « Maisons-Alfort », « Labège » ou « Maison-Rouge » étaient pris pour
// des salles. Le terme doit être suivi d'autre chose qu'une lettre ou un trait d'union (« Bât. A », « Salle 3 », « Amphi »).
/** Lieux savants souvent écrits sans leur ville (E7, 15/12/2026) : motif du lieu, commune, code postal. */
export const LIEUX_CONNUS = [
  [/\bsorbonne\b(?!\s+(?:abu|abou)\b)/i, 'Paris', '75005'], [/\bjussieu\b/i, 'Paris', '75005'], [/\bcoll[eè]ge de france\b/i, 'Paris', '75005'],
  [/\b(?:inha|institut national d'histoire de l'art)\b/i, 'Paris', '75002'], [/\bcampus condorcet\b/i, 'Aubervilliers', '93300'],
  [/\b(?:ehess|maison de la recherche)\b.*\braspail\b/i, 'Paris', '75006'],
];
/** Commune d'un lieu savant connu nommé dans le texte, ou null. */
export function lieuConnu(texte) {
  const t = String(texte ?? '');
  for (const [re, ville, cp] of LIEUX_CONNUS) if (re.test(t)) return { ville, cp };
  return null;
}
const motsVille = s => norm(s).replace(/\bst\b/g, 'saint').replace(/\bste\b/g, 'sainte').replace(/\blez\b/g, 'les').split(' ').filter(Boolean);
/** Le nom de la commune ouvre la ville écrite, mot pour mot (« Lyon 7e » et Lyon, « Annecy-le-Vieux » et Annecy : oui ;
 *  « Sorbonne » et Sorbon, « Marne-la-Vallée » et La Vallée, « La Plaine-Saint-Denis » et Saint-Martin-la-Plaine : non). */
export function nomCompatible(commune, ecrit) {
  const e = motsVille(ecrit), c = motsVille(String(commune ?? '').replace(/\s+\d+(er|e)\s+arrondissement$/i, ''));
  return c.length > 0 && c.length <= e.length && c.every((m, i) => e[i] === m);
}
export function distanceKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export const ECART_MAX_KM = 50;
/** Webinaire sans adresse (E7, 15/12/2026 : « ERC Synergy Grant webinar » placé à Sienne, ville de l'agenda qui l'annonçait,
 *  avec 6 h 25 de trajet) : un événement en ligne n'a ni ville ni trajet. Une adresse écrite (salle, rue) garde l'hybride. */
export function webinaireSansLieu(titre, lieu) {
  const l = String(lieu ?? '').trim();
  return /(?<![\p{L}])(webinar|webinars|webinaire|webinaires|webinario|webinarios|online[- ]seminar|online[- ]lecture|virtual seminar)(?![\p{L}])/iu.test(String(titre ?? ''))
    && (!l || /^(online|en ligne|zoom|teams|webex|visio\S*|virtual|virtuel(le)?|https?:\S+)$/i.test(l));
}

export const PAS_UNE_VILLE = /^(?:(?:salle|room|amphi|amphith[ée][aâ]tre|auditorium|b[aâ]timent|b[aâ]t|building|campus|site|espace|maison|universit[ée]|university|laboratoire|lab|institut|centre|center|h[oô]tel)(?![\p{L}-])|\d)/iu;

/** Premier code postal français plausible du texte (5 chiffres isolés, département existant), ou ''. */
export function codePostal(texte) {
  const m = String(texte ?? '').match(/(?<!\d|\d[.,])((?:0[1-9]|[1-8]\d|9[0-5]|97[1-6]|98[78])\d{3})(?!\d|[.,]\d)/);
  return m ? m[1] : '';
}

async function ban(params) {
  const u = 'https://api-adresse.data.gouv.fr/search/?' + new URLSearchParams({ type: 'municipality', ...params });
  const r = await fetch(u, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) return [];
  return (await r.json()).features ?? [];
}
const point = (f) => ({ lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], ville: String(f.properties.city ?? f.properties.name ?? '').replace(/\s+\d+(er|e)\s+arrondissement$/i, ''), cp: f.properties.postcode ?? '' });
const estOutreMer = (f) => /^9[78]/.test(String(f.properties.postcode ?? f.properties.citycode ?? ''));

/** { lat, lon, ville, cp } ou null. contexte : titre et autres textes de l'événement (pour repérer l'outre-mer). */
export async function coordsFrance(ville, lieu = '', contexte = '') {
  let v = String(ville ?? '').trim();
  let cp = codePostal(lieu) || codePostal(v);
  // 5. Lieu savant connu, quand la ville écrite n'en est pas une (« Sorbonne », « Salle 105 ») ou manque.
  const connu = lieuConnu(`${v} ${lieu}`);
  if (connu && (!v || PAS_UNE_VILLE.test(v) || lieuConnu(v))) { v = connu.ville; cp = cp || connu.cp; }
  if (cp) {
    const fcp = (await ban({ q: cp, limit: '1' }))[0];
    if (v && !PAYS.has(norm(v))) {
      const f = (await ban({ q: v, postcode: cp, limit: '1' }))[0];
      // 6. La ville écrite doit être celle du code postal (à 50 km près) : sinon le code postal gagne.
      if (f && (!fcp || distanceKm(point(f), point(fcp)) <= ECART_MAX_KM) && nomCompatible(f.properties.city ?? f.properties.name, v)) return point(f);
    }
    if (fcp) return point(fcp);
  }
  if (!v || PAYS.has(norm(v)) || /en ligne/i.test(v)) return null;
  // 14/12/2026 (tests C1, Y7) : une salle ou une adresse prise pour une ville (« Salle 105 », Sciencesconf) partait à la
  // Base adresse nationale, qui rendait la commune la plus ressemblante (en Gironde, à 3 h 05 de Paris) ; ni salle ni
  // numéro ne sont des communes, et une réponse dont le nom ne correspond pas doit être sûre (score de la BAN).
  if (PAS_UNE_VILLE.test(v)) return null;
  const tous = await ban({ q: v, limit: '10' });
  if (!tous.length) return null;
  const exacts = tous.filter(f => norm(f.properties.city ?? f.properties.name) === norm(v));
  // 4. Sans nom exact, seulement une commune dont tous les mots du nom sont écrits (« Lyon 7e »), jamais un nom voisin.
  const candidats = exacts.length ? exacts : tous.filter(f => (f.properties.score ?? 0) >= 0.8 && nomCompatible(f.properties.city ?? f.properties.name, v));
  if (!candidats.length) return null;
  const dom = OUTRE_MER.test(`${v} ${lieu} ${contexte}`);
  candidats.sort((a, b) => (dom ? 0 : (estOutreMer(a) ? 1 : 0) - (estOutreMer(b) ? 1 : 0))
    || (exacts.length ? (b.properties.population ?? 0) - (a.properties.population ?? 0) : 0));
  return point(candidats[0]);
}
