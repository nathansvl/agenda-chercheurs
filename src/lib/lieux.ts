// Point de départ et temps de trajet.
// Le lieu tapé est cherché dans la Base adresse nationale (France), sinon dans OpenStreetMap ; seules les
// coordonnées arrondies au centième de degré (environ 1 km) sont gardées.
// Temps de trajet de la version de test : ESTIMATION à partir de la distance (voir « Comment ça marche »),
// remplacée à l'ouverture par une table calculée sur les horaires SNCF.

export type Point = { lat: number; lon: number; libelle: string };

const arrondir = (x: number) => Math.round(x * 100) / 100;

export async function chercherLieu(texte: string): Promise<Point | null> {
  const q = texte.trim();
  if (!q) return null;
  try {
    const r = await fetch(`https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(q)}&limit=1`, { signal: AbortSignal.timeout(4000) });
    if (r.ok) {
      const j = await r.json();
      const f = j.features?.[0];
      if (f && f.properties?.score > 0.45) {
        const [lon, lat] = f.geometry.coordinates;
        const lib = f.properties.type === 'municipality' ? f.properties.city : `${f.properties.name}, ${f.properties.city}`;
        return { lat: arrondir(lat), lon: arrondir(lon), libelle: lib };
      }
    }
  } catch {}
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`, {
      headers: { 'User-Agent': 'agenda-chercheurs/0.1 (agenda de la recherche)' }, signal: AbortSignal.timeout(5000),
    });
    if (r.ok) {
      const j = await r.json();
      if (j[0]) return { lat: arrondir(+j[0].lat), lon: arrondir(+j[0].lon), libelle: q };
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

/** Estimation en minutes, prudente : détour de la route ou du rail, vitesse moyenne, temps d'accès. */
export function tempsEstime(km: number, transport: 'train' | 'voiture' | 'les_deux') {
  const voiture = 10 + (km * 1.3) / 75 * 60;
  const train = km < 40 ? 25 + (km * 1.3) / 45 * 60 : 40 + (km * 1.25) / (km > 250 ? 170 : 95) * 60;
  const m = transport === 'voiture' ? voiture : transport === 'train' ? train : Math.min(voiture, train);
  return Math.round(m / 5) * 5;
}

export function dureeLisible(min: number) {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

const VOISINS_FR = ['BE', 'CH', 'DE', 'IT', 'ES', 'LU', 'MC', 'AD', 'GB', 'NL'];
const EUROPE = ['AT', 'PT', 'IE', 'DK', 'SE', 'NO', 'FI', 'PL', 'CZ', 'SK', 'HU', 'SI', 'HR', 'GR', 'RO', 'BG', 'EE', 'LV', 'LT', 'MT', 'CY', 'IS'];
export function cercle(pays: string): 'france' | 'voisins' | 'europe' | 'monde' {
  if (pays === 'FR') return 'france';
  if (VOISINS_FR.includes(pays)) return 'voisins';
  if (EUROPE.includes(pays)) return 'europe';
  return 'monde';
}
