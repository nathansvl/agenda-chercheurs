// Point de départ et temps de trajet.
// Le lieu tapé est cherché dans la Base adresse nationale (France), sinon dans OpenStreetMap ; seules les
// coordonnées arrondies au centième de degré (environ 1 km) sont gardées.
// Temps de trajet de la version de test : ESTIMATION à partir de la distance (voir « Comment ça marche »),
// remplacée à l'ouverture par une table calculée sur les horaires SNCF.

export type Point = { lat: number; lon: number; libelle: string };

const arrondir = (x: number) => Math.round(x * 100) / 100;

const norm = (x: string) => x.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Trouve la COMMUNE désignée par le texte (« Saint-Étienne Châteaucreux », « Paris Sorbonne », « Lyon Part-Dieu »).
 *  On ne garde jamais une rue ni un lieu-dit : seulement la commune, au centre, arrondie au kilomètre.
 *  Une commune n'est retenue que si tous les mots de son nom figurent dans le texte tapé. */
export async function chercherLieu(texte: string): Promise<Point | null> {
  const q = texte.trim();
  if (!q) return null;
  const tape = ' ' + norm(q) + ' ';
  // La Base adresse ne trouve rien pour « Lyon Part-Dieu » : on raccourcit le texte mot à mot (« Lyon Part », « Lyon »).
  const mots = q.split(/\s+/);
  for (let n = mots.length; n >= 1; n--) {
    try {
      const essai = mots.slice(0, n).join(' ');
      const r = await fetch(`https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(essai)}&type=municipality&limit=10`, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) continue;
      const j = await r.json();
      const candidats = (j.features ?? []).filter((f: any) => norm(f.properties.city ?? f.properties.name).split(' ').every((m: string) => tape.includes(' ' + m + ' ')))
        .sort((a: any, b: any) => (norm(b.properties.city).length - norm(a.properties.city).length) || ((b.properties.population ?? 0) - (a.properties.population ?? 0)));
      const f = candidats[0];
      if (f) {
        const [lon, lat] = f.geometry.coordinates;
        const dep = String(f.properties.context ?? '').split(',')[1]?.trim();
        return { lat: arrondir(lat), lon: arrondir(lon), libelle: dep ? `${f.properties.city} (${dep})` : f.properties.city };
      }
    } catch {}
  }
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&addressdetails=1&featureType=city&q=${encodeURIComponent(q)}`, {
      headers: { 'User-Agent': 'agenda-chercheurs/0.1 (agenda de la recherche)' }, signal: AbortSignal.timeout(5000),
    });
    if (r.ok) {
      const j = await r.json();
      const a = j[0]?.address ?? {};
      const ville = a.city ?? a.town ?? a.village ?? a.municipality;
      if (j[0] && ville) return { lat: arrondir(+j[0].lat), lon: arrondir(+j[0].lon), libelle: a.country ? `${ville} (${a.country})` : ville };
    }
  } catch {}
  return null;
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
export function cercle(pays: string): 'france' | 'voisins' | 'europe' | 'monde' {
  if (pays === 'FR') return 'france';
  if (VOISINS_FR.includes(pays)) return 'voisins';
  if (EUROPE.includes(pays)) return 'europe';
  return 'monde';
}
