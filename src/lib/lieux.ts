// Point de départ et temps de trajet.
// Le lieu tapé est cherché dans la Base adresse nationale (France), sinon dans OpenStreetMap ; seules les
// coordonnées arrondies au centième de degré (environ 1 km) sont gardées.
// Temps de trajet de la version de test : ESTIMATION à partir de la distance (voir « Comment ça marche »),
// remplacée à l'ouverture par une table calculée sur les horaires SNCF.

export type Point = { lat: number; lon: number; libelle: string };

const arrondir = (x: number) => Math.round(x * 100) / 100;

const norm = (x: string) => x.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// R39 (30/11/2026) : avant, un essai de 6 s par mot tapé, en série, puis 5 s chez Nominatim (jusqu'à 65 s quand la Base
// adresse ne répondait pas). Désormais : le texte entier d'abord, puis au plus 4 débuts du texte en parallèle ; 4 s en tout
// pour la Base adresse et 3 s pour Nominatim ; une panne (réseau, délai, 5xx) arrête la Base adresse au lieu de réessayer ;
// le résultat est gardé en mémoire de l'instance (même texte tapé en direct puis à l'enregistrement du profil) ; et la
// recherche s'arrête si le navigateur abandonne la requête (signal).
const DELAI_BAN = 4000, DELAI_OSM = 3000;
const cache = new Map<string, { quand: number; point: Point | null }>();
const CACHE_MAX = 500, CACHE_DUREE = 24 * 3600_000;

class Panne extends Error {}
const avecDelai = (ms: number, signal?: AbortSignal) => signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);

/** Une commune de la Base adresse dont tous les mots du nom figurent dans le texte tapé ; null si rien ; Panne si l'API ne répond pas. */
async function baseAdresse(essai: string, tape: string, signal: AbortSignal): Promise<Point | null> {
  let r: Response;
  try { r = await fetch(`https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(essai)}&type=municipality&limit=10`, { signal }); }
  catch { throw new Panne('base adresse injoignable'); }
  if (r.status >= 500 || r.status === 429) throw new Panne(`base adresse : ${r.status}`);
  if (!r.ok) return null;
  const j = await r.json().catch(() => ({}));
  // Une commune choisie dans la liste arrive avec son département (« Clermont-Ferrand (63) ») : celle-là d'abord.
  const depDe = (f: any) => String(f.properties.context ?? '').split(',')[0]?.trim();
  const depTape = (x: any) => tape.includes(' ' + norm(depDe(x) ?? '') + ' ') ? 1 : 0;
  const candidats = (j.features ?? []).filter((f: any) => norm(f.properties.city ?? f.properties.name).split(' ').every((m: string) => tape.includes(' ' + m + ' ')))
    .sort((a: any, b: any) => (depTape(b) - depTape(a)) || (norm(b.properties.city).length - norm(a.properties.city).length) || ((b.properties.population ?? 0) - (a.properties.population ?? 0)));
  const f = candidats[0];
  if (!f) return null;
  const [lon, lat] = f.geometry.coordinates;
  const dep = String(f.properties.context ?? '').split(',')[1]?.trim();
  return { lat: arrondir(lat), lon: arrondir(lon), libelle: dep ? `${f.properties.city} (${dep})` : f.properties.city };
}

async function nominatim(q: string, signal: AbortSignal): Promise<Point | null> {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&addressdetails=1&featureType=city&q=${encodeURIComponent(q)}`, {
    headers: { 'User-Agent': 'agenda-chercheurs/0.1 (agenda de la recherche)' }, signal,
  });
  if (r.status >= 500 || r.status === 429) throw new Panne(`nominatim : ${r.status}`);
  if (!r.ok) return null;
  const j = await r.json();
  const a = j[0]?.address ?? {};
  const ville = a.city ?? a.town ?? a.village ?? a.municipality;
  return j[0] && ville ? { lat: arrondir(+j[0].lat), lon: arrondir(+j[0].lon), libelle: a.country ? `${ville} (${a.country})` : ville } : null;
}

/** Trouve la COMMUNE désignée par le texte (« Saint-Étienne Châteaucreux », « Paris Sorbonne », « Lyon Part-Dieu »).
 *  On ne garde jamais une rue ni un lieu-dit : seulement la commune, au centre, arrondie au kilomètre.
 *  Une commune n'est retenue que si tous les mots de son nom figurent dans le texte tapé. */
export async function chercherLieu(texte: string, signal?: AbortSignal): Promise<Point | null> {
  const q = texte.trim().replace(/\s+/g, ' ').slice(0, 120);
  if (!q) return null;
  const cle = norm(q);
  const connu = cache.get(cle);
  if (connu && Date.now() - connu.quand < CACHE_DUREE) return connu.point;
  const tape = ' ' + cle + ' ';
  let point: Point | null = null, panne = false;
  // La Base adresse ne trouve rien pour « Lyon Part-Dieu » : on essaie aussi les débuts du texte (« Lyon Part », « Lyon »).
  const sig = avecDelai(DELAI_BAN, signal);
  try {
    point = await baseAdresse(q, tape, sig);
    if (!point) {
      const mots = q.split(' ');
      const essais: string[] = [];
      for (let n = Math.min(mots.length - 1, 4); n >= 1; n--) essais.push(mots.slice(0, n).join(' '));
      // En parallèle ; le plus long début qui donne une commune l'emporte, comme dans l'ancienne boucle.
      const res = await Promise.allSettled(essais.map(e => baseAdresse(e, tape, sig)));
      point = res.map(x => x.status === 'fulfilled' ? x.value : null).find(Boolean) ?? null;
      if (!point && res.some(x => x.status === 'rejected')) panne = true;
    }
  } catch { panne = true; }
  if (!point && !signal?.aborted) {
    try { point = await nominatim(q, avecDelai(DELAI_OSM, signal)); } catch { panne = true; }
  }
  // Une réponse sûre est gardée, même « aucune commune » ; une panne ne l'est pas, pour réessayer la fois suivante.
  if (point || !panne) {
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
    cache.set(cle, { quand: Date.now(), point });
  }
  return point;
}

/** Tests à l'aveugle du 01/12/2026 (T4) : « Clermont » était retenu tout seul comme Clermont (Oise), 10 000 habitants, avant
 *  même la fin de la frappe, alors que Clermont-Ferrand en compte 146 000. Quand le texte tapé désigne plusieurs communes
 *  (début d'un nom plus peuplé, ou homonymes de taille voisine), on propose la liste au lieu de choisir. Rien n'est retenu
 *  sans confirmation ; renvoie null quand le texte désigne sans doute possible une commune (la recherche habituelle suit). */
export async function communesPossibles(texte: string, signal?: AbortSignal): Promise<Point[] | null> {
  const q = texte.trim().replace(/\s+/g, ' ').slice(0, 120);
  const nq = norm(q);
  if (nq.length < 2 || /\(\s*\w+\s*\)$/.test(q)) return null;   // déjà choisie dans la liste (« … (63) »)
  let r: Response;
  try { r = await fetch(`https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(q)}&type=municipality&autocomplete=1&limit=15`, { signal: avecDelai(DELAI_BAN, signal) }); }
  catch { return null; }
  if (!r.ok) return null;
  const j = await r.json().catch(() => ({}));
  const vus = new Set<string>();
  const liste = (j.features ?? []).map((f: any) => {
    const nom = String(f.properties.city ?? f.properties.name ?? ''); const dep = String(f.properties.context ?? '').split(',')[0]?.trim();
    const [lon, lat] = f.geometry.coordinates;
    return { nom, dep, pop: Number(f.properties.population ?? 0), lat: arrondir(lat), lon: arrondir(lon) };
  }).filter((x: any) => x.nom && norm(x.nom).startsWith(nq) && !/arrondissement/i.test(x.nom) && !vus.has(x.nom + x.dep) && (vus.add(x.nom + x.dep), true))
    .sort((a: any, b: any) => b.pop - a.pop);
  if (liste.length < 2) return null;
  const exacts = liste.filter((x: any) => norm(x.nom) === nq);
  // Sans ambiguïté : la commune au nom exact est la plus peuplée, et aucun homonyme n'approche sa taille.
  if (exacts.length && exacts[0] === liste[0] && !(exacts[1] && exacts[1].pop >= exacts[0].pop * 0.3)) return null;
  return liste.slice(0, 5).map((x: any) => ({ lat: x.lat, lon: x.lon, libelle: x.dep ? `${x.nom} (${x.dep})` : x.nom }));
}

export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Estimation en minutes, à partir de la distance : détour, vitesse moyenne et temps d'accès.
 *  Train : régional jusqu'à 150 km, grande vitesse au-delà (calé sur Lyon-Paris, Lyon-Saint-Étienne, Lyon-Grenoble, Lyon-Marseille : écart de 5 à 15 min). */
export function tempsEstime(km: number, transport: 'train' | 'voiture' | 'les_deux') {
  const voiture = 10 + (km * 1.25) / 80 * 60;
  const train = km < 150 ? 20 + (km * 1.15) / 95 * 60 : 30 + (km * 1.05) / 230 * 60;
  const m = transport === 'voiture' ? voiture : transport === 'train' ? train : Math.min(voiture, train);
  return Math.round(m / 5) * 5;
}

/** Au-delà de 150 km, l'estimation ignore les correspondances et les lignes lentes : on affiche une fourchette prudente
 *  (de l'estimation grande vitesse à 1,8 fois plus), en attendant la table des vrais horaires SNCF. */
export function fourchette(km: number, minutes: number): [number, number] | null {
  if (km < 150) return null;
  return [minutes, Math.round(minutes * 1.8 / 15) * 15];
}

/** Durée lisible dans la langue affichée (A44) : « 5 h 45 » en français, « 5 hr 45 min » en anglais, « 5 Std. 45 Min. » en allemand.
 *  Sans traducteur, la notation française. */
/** Temps de trajet affiché (tests à l'aveugle du 01/12/2026, T1 et T3 : Turin « 1 h 35 » sur la fiche, « ≈ 2 h 45 » sur
 *  l'écran d'analyse, une fourchette sur la carte). Une seule valeur partout : celle qui classe l'événement, c'est-à-dire
 *  le haut de la fourchette quand le temps n'est qu'estimé (hors réseau SNCF), précédé de « ≈ ». */
export function dureeTrajet(minutes: number | null | undefined, minutesMax: number | null | undefined, t?: (cle: string, vars?: Record<string, string | number>) => string, avion?: boolean) {
  const m = minutesMax ?? minutes;
  if (m == null) return '';
  const d = (minutesMax != null ? '≈ ' : '') + dureeLisible(m, t);
  // Tests à l'aveugle T9 (01/12/2026) : au-delà des mers, la durée est celle d'un vol, et elle le dit.
  if (!avion) return d;
  const r = t ? t('trajet.en_avion', { duree: d }) : '';
  return r && r !== 'trajet.en_avion' ? r : `${d} en avion`;
}

export function dureeLisible(min: number, t?: (cle: string, vars?: Record<string, string | number>) => string) {
  const h = Math.floor(min / 60), m = min % 60;
  const fr = min < 60 ? `${min} min` : m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
  if (!t) return fr;
  const cle = min < 60 ? 'duree.min' : m ? 'duree.hm' : 'duree.h';
  const r = t(cle, { h, m: min < 60 ? min : m, mm: String(m).padStart(2, '0') });
  return r === cle ? fr : r;
}

// Lieu affiché (fiche et mail, A32) : sans doublon (la ville est souvent déjà dans le lieu) et sans les accents perdus
// les plus courants de la source.
const ACCENTS: [RegExp, string][] = [[/\bBatiment\b/g, 'Bâtiment'], [/\bbatiment\b/g, 'bâtiment'], [/\bAmphitheatre\b/g, 'Amphithéâtre'], [/\bUniversite\b/g, 'Université'], [/\bEcole\b/g, 'École'], [/\bSalle des fetes\b/g, 'Salle des fêtes']];
export const corrigerAccents = (s: string) => ACCENTS.reduce((x, [re, par]) => x.replace(re, par), s);
export function lieuLisible(lieu: string, ville: string) {
  const morceaux = [...new Map(corrigerAccents(lieu || '').split(/\s*,\s*/).filter(Boolean).map(m => [norm(m), m])).values()];
  const brut = morceaux.join(', ');
  const villeDeja = !ville || norm(brut).includes(norm(ville));
  return [brut, villeDeja ? '' : ville].filter(Boolean).join(', ');
}

/** Prix recopié de la source (A04) : au-delà de 80 caractères, coupé à la fin d'un mot, avec « … ». */
export function prixCourt(p: string) {
  if (p.length <= 80) return p;
  const coupe = p.lastIndexOf(' ', 80);
  return p.slice(0, coupe > 40 ? coupe : 80).replace(/[\s,;:.\-–]+$/, '') + '…';
}

const VOISINS_FR = ['BE', 'CH', 'DE', 'IT', 'ES', 'LU', 'MC', 'AD', 'GB', 'NL'];
const EUROPE = ['AT', 'PT', 'IE', 'DK', 'SE', 'NO', 'FI', 'PL', 'CZ', 'SK', 'HU', 'SI', 'HR', 'GR', 'RO', 'BG', 'EE', 'LV', 'LT', 'MT', 'CY', 'IS'];
/** Filtre « En France » ou « À l'étranger » de l'agenda (14/12/2026, idée de Gilles Dumont, univ-droit) : le pays de
 *  l'événement, même en visio (une visio organisée à Montréal est « à l'étranger »). Un événement sans pays connu n'est
 *  dans aucun des deux côtés : il ne reste visible qu'avec « Partout ». */
export type CotePays = 'france' | 'etranger';
export function cotePays(e: { pays?: string | null }): CotePays | '' {
  const p = (e.pays ?? '').trim().toUpperCase();
  return !p ? '' : p === 'FR' ? 'france' : 'etranger';
}
export function cercle(pays: string): 'france' | 'voisins' | 'europe' | 'monde' {
  if (pays === 'FR') return 'france';
  if (VOISINS_FR.includes(pays)) return 'voisins';
  if (EUROPE.includes(pays)) return 'europe';
  return 'monde';
}
