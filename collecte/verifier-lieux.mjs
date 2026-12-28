// Contrôle des lieux des événements à venir (E7, passe C2 du 15/12/2026 : la Sorbonne dans les Ardennes, le LIP6 en Gironde,
// un webinaire placé à Sienne). Pour chaque événement situé en France, le point doit être à 50 km au plus de la commune que
// la fiche elle-même désigne : code postal du lieu, lieu savant connu (Sorbonne, Jussieu...), ou ville écrite quand c'est une
// commune. Un point plus loin est remplacé par cette commune ; une « ville » qui n'est pas une commune (« Sorbonne »,
// « Salle 105 ») est regéocodée par collecte/geocoder-fr.mjs, et le point est retiré si rien ne la confirme (lieu à préciser
// plutôt qu'un lieu faux). Un événement en ligne (ou un webinaire sans adresse) perd ville et point. Les temps de trajet se
// calculent au tri à partir du point : ils suivent. Gratuit, sans IA ; une seule lecture de la table (colonnes utiles).
//   node --env-file=.env.local collecte/verifier-lieux.mjs              essai : liste ce qui changerait, n'écrit rien
//   node --env-file=.env.local collecte/verifier-lieux.mjs --appliquer [--sauvegarde fichier.json]
import pg from 'pg';
import fs from 'node:fs';
import { coordsFrance, codePostal, pointAdresse, lieuConnu, distanceKm, ECART_MAX_KM, webinaireSansLieu, nomCompatible, PAS_UNE_VILLE } from './geocoder-fr.mjs';
import { poserEspace } from './espace-tache.mjs';
// F4 (passe C3, 24/12/2026) : --adresses ajoute le point de l'adresse écrite dans le lieu (numéro, voie, code postal) à la
// place du centre de la commune (tous les lieux de Paris au même point) ; et le code postal ignore les numéros de salle
// (« Amphithéâtre 19000 73000 JACOB BELLECOMBETTE » rangé à Tulle).

const appliquer = process.argv.includes('--appliquer');
const iSauv = process.argv.indexOf('--sauvegarde');
const fichierSauvegarde = iSauv > 0 ? process.argv[iSauv + 1] : `lieux-avant-${new Date().toISOString().slice(0, 10)}.json`;
const norm = s => String(s ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// « Lyon 7e », « Paris 5e arrondissement », « Grenoble Cedex 9 », « Caen (14) » : la commune seule.
const villeSeule = v => norm(String(v ?? '').replace(/\([^)]*\)/g, ' ')).replace(/\b\d+\s*(er|e|eme)?\b/g, ' ').replace(/\b(arrondissement|cedex)\b/g, ' ').replace(/\s+/g, ' ').trim();

const r = await fetch('https://geo.api.gouv.fr/communes?fields=nom,centre,codesPostaux,population&format=json', { headers: { 'User-Agent': 'aux-aguets/1.0' } });
const communes = (await r.json()).filter(x => x.centre).map(x => ({ nom: x.nom, cps: x.codesPostaux ?? [], pop: x.population ?? 0, lat: x.centre.coordinates[1], lon: x.centre.coordinates[0] }));
const parNom = new Map(), parCp = new Map();
for (const x of communes) {
  const k = norm(x.nom); (parNom.get(k) ?? parNom.set(k, []).get(k)).push(x);
  for (const cp of x.cps) (parCp.get(cp) ?? parCp.set(cp, []).get(cp)).push(x);
}
const plusPeuplee = l => [...l].sort((a, b) => b.pop - a.pop)[0];
// Parmi les communes d'un code postal (73000 : Chambéry, Jacob-Bellecombette, Barberaz...), celle que le lieu nomme.
const communeNommee = (l, texte) => { const t = ` ${norm(texte)} `; return [...l].filter(x => t.includes(` ${norm(x.nom)} `)).sort((a, b) => b.nom.length - a.nom.length)[0] ?? plusPeuplee(l); };
const adresses = process.argv.includes('--adresses');
const plusProche = (l, p) => Math.min(...l.map(x => distanceKm(x, p)));
const METROPOLE = p => p.lat > 41.2 && p.lat < 51.2 && p.lon > -5.3 && p.lon < 9.7;

const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect(); await poserEspace(c);
const evts = (await c.query(`select id, titre, lieu, ville, pays, lat, lon, en_ligne from app.evenements
  where espace = 'chercheurs' and not masque and (coalesce(date_fin, date_debut) >= current_date or date_limite >= current_date)
    and (en_ligne or lat is not null or coalesce(ville, '') <> '')`)).rows;

const changements = [], nonVerifies = [];
let dernierOsm = 0;
/** Ville hors de la Base adresse : OpenStreetMap (Nominatim), une requête par seconde au plus. { lat, lon, ville, pays } ou null. */
async function osm(ville) {
  const attente = dernierOsm + 1100 - Date.now(); if (attente > 0) await new Promise(ok => setTimeout(ok, attente)); dernierOsm = Date.now();
  try {
    const j = await (await fetch('https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ q: ville, format: 'jsonv2', limit: '1', addressdetails: '1', 'accept-language': 'fr' }),
      { headers: { 'User-Agent': 'aux-aguets-collecte/1.0 (https://auxaguets.org)' }, signal: AbortSignal.timeout(8000) })).json();
    const a = j[0]?.address ?? {};
    const nom = a.city ?? a.town ?? a.village ?? a.municipality ?? a.suburb ?? ville;
    // Une commune ou un territoire (« political » : Marne-la-Vallée) peut remplacer le point ; un bâtiment (université) ne fait
    // que le confirmer.
    return j[0] ? { lat: +j[0].lat, lon: +j[0].lon, ville: nom, pays: String(a.country_code ?? '').toUpperCase() || 'FR',
      commune: ['city', 'town', 'village', 'municipality', 'administrative', 'political', 'suburb', 'island', 'quarter', 'neighbourhood'].includes(j[0].addresstype) } : null;
  } catch { return null; }
}   // { e, nouveau: {ville, lat, lon, en_ligne}, raison }
const geo = new Map(), geoAdresse = new Map();
const regeocoder = async (e) => {
  const k = `${e.ville}|${e.lieu}`;
  if (!geo.has(k)) geo.set(k, await coordsFrance(e.ville, e.lieu ?? '', '').catch(() => undefined));
  return geo.get(k);
};
for (const e of evts) {
  const pays = (e.pays || 'FR').toUpperCase();
  // 1. Webinaire sans adresse encore rangé sur place : en ligne, ni ville ni point. (Un événement déjà marqué en ligne n'a
  //    ni carte ni trajet sur la fiche, même s'il garde un point : on n'y touche pas.)
  if (e.en_ligne) continue;
  if (webinaireSansLieu(e.titre, e.lieu)) {
    changements.push({ e, nouveau: { ville: '', lat: null, lon: null, en_ligne: true, pays }, raison: 'webinaire sans adresse' });
    continue;
  }
  if (pays !== 'FR' || e.lat == null) continue;
  const p = { lat: Number(e.lat), lon: Number(e.lon) };
  // 2. Commune désignée par la fiche : code postal, lieu savant connu, ville écrite.
  const cp = codePostal(e.lieu) || codePostal(e.ville);
  const connu = lieuConnu(`${e.ville ?? ''} ${e.lieu ?? ''}`);
  const memeNom = parNom.get(villeSeule(e.ville)) ?? [];
  let attendu = null, raison = '';
  if (cp && parCp.has(cp)) {
    if (plusProche(parCp.get(cp), p) > ECART_MAX_KM) { attendu = communeNommee(parCp.get(cp), `${e.lieu ?? ''} ${e.ville ?? ''}`); raison = `code postal ${cp}`; }
  } else if (connu && (!memeNom.length || PAS_UNE_VILLE.test(e.ville ?? '') || lieuConnu(e.ville))) {
    const l = parNom.get(norm(connu.ville)) ?? [];
    if (l.length && plusProche(l, p) > ECART_MAX_KM) { attendu = plusPeuplee(l); raison = `lieu connu (${connu.ville})`; }
  } else if (memeNom.length) {
    if (plusProche(memeNom, p) > ECART_MAX_KM) {
      const f = await regeocoder(e);
      attendu = f && plusProche(memeNom, f) <= ECART_MAX_KM ? { nom: f.ville, lat: f.lat, lon: f.lon } : plusPeuplee(memeNom);
      raison = `ville écrite (${e.ville}) loin du point`;
    }
  } else {
    // La « ville » n'est pas une commune française (« Sorbonne », « Marne-la-Vallée », « Toronto ») : nouveau géocodage
    // par la Base adresse corrigée, sinon par OpenStreetMap (ville étrangère rangée en France par la source). Rien de
    // trouvé : on laisse le point tel quel, et on le signale.
    let f = await regeocoder(e);
    if (f === undefined) continue;   // panne de la Base adresse : on ne touche à rien
    if (!f) f = await osm(e.ville);
    if (!f) { nonVerifies.push(e); continue; }
    if (distanceKm(f, p) > ECART_MAX_KM) {
      if (f.commune === false) { nonVerifies.push(e); continue; }
      attendu = { nom: f.commune ? e.ville : f.ville, lat: f.lat, lon: f.lon, pays: f.pays }; raison = `« ${e.ville} » n'est pas une commune`;
    }
  }
  if (!attendu && !METROPOLE(p) && !/^9[78]/.test(cp) && memeNom.length) {
    const f = await regeocoder(e);
    if (f === undefined) continue;
    if (!f) { changements.push({ e, nouveau: { ville: e.ville, lat: null, lon: null, en_ligne: false }, raison: 'point hors de France' }); continue; }
    if (distanceKm(f, p) > ECART_MAX_KM) { attendu = { nom: f.ville, lat: f.lat, lon: f.lon }; raison = 'point hors de France'; }
  }
  if (attendu) changements.push({ e, nouveau: { ville: attendu.nom, lat: Math.round(attendu.lat * 1e4) / 1e4, lon: Math.round(attendu.lon * 1e4) / 1e4, en_ligne: false, pays: attendu.pays ?? pays }, raison });
  // Point de l'adresse, autour du point de la commune (corrigé ou non) : seulement s'il s'en écarte de plus de 200 m.
  if (adresses && e.lieu) {
    const ici = attendu ? { lat: attendu.lat, lon: attendu.lon } : p;
    const v = attendu ? attendu.nom : e.ville, k = `${v}|${e.lieu}`;
    if (!geoAdresse.has(k)) geoAdresse.set(k, await pointAdresse(e.lieu, v ?? '', ici).catch(() => undefined));
    const a = geoAdresse.get(k);
    if (a && distanceKm(a, ici) > 0.2) {
      const x = attendu ? changements[changements.length - 1] : null;
      if (x) { x.nouveau.lat = a.lat; x.nouveau.lon = a.lon; if (a.commune) x.nouveau.ville = a.commune; x.raison += ', adresse'; }
      else changements.push({ e, nouveau: { ville: a.commune ?? e.ville, lat: a.lat, lon: a.lon, en_ligne: false, pays }, raison: a.commune ? 'adresse dans une autre commune' : 'adresse' });
    }
  }
}

const parRaison = {};
for (const x of changements) {
  const k = x.raison.replace(/ \(.*\)| ».*|code postal \d+/g, m => m.startsWith('code') ? 'code postal' : '');
  parRaison[k] = (parRaison[k] ?? 0) + 1;
  const km = x.e.lat != null && x.nouveau.lat != null ? Math.round(distanceKm({ lat: +x.e.lat, lon: +x.e.lon }, x.nouveau)) + ' km' : '';
  console.log(`${x.e.id.padEnd(44)} ${String(x.e.ville).slice(0, 18).padEnd(18)} -> ${String(x.nouveau.ville || (x.nouveau.en_ligne ? 'en ligne' : 'à préciser')).padEnd(16)} ${km.padStart(7)}  ${x.raison} | ${x.e.titre.slice(0, 50)}`);
}
console.log(`\n${evts.length} événements à venir lus, ${changements.length} lieux à corriger :`, parRaison);
if (nonVerifies.length) console.log(`${nonVerifies.length} « villes » introuvables, point laissé tel quel : ${[...new Set(nonVerifies.map(e => e.ville))].join(', ')}`);
if (appliquer && changements.length) {
  fs.writeFileSync(fichierSauvegarde, JSON.stringify(changements.map(x => x.e), null, 1));
  console.log(`sauvegarde des lignes avant modification : ${fichierSauvegarde}`);
  await c.query('begin');
  for (const x of changements)
    await c.query('update app.evenements set ville = $2, lat = $3, lon = $4, en_ligne = $5, pays = $6 where id = $1', [x.e.id, x.nouveau.ville ?? '', x.nouveau.lat, x.nouveau.lon, x.nouveau.en_ligne, x.nouveau.pays]);
  await c.query('commit');
  console.log(`${changements.length} événements corrigés.`);
}
await c.end();
