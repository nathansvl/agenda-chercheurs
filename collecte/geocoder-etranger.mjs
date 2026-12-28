// G4 (passe à l'aveugle C4, 25/12/2026, Z5-08) : « un séminaire sur place à Marbourg est classé dans la zone des 2 h, sans
// temps de trajet ». 52 événements de l'université de Marbourg n'avaient pas de coordonnées : la source est déclarée avec la
// ville en français (« Marbourg »), et Nominatim ne connaît la ville que sous son nom allemand. Sans coordonnées, le tri les
// range « sans lieu », au milieu de la liste, comme si le lieu pouvait être à côté.
// Géocodage d'une ville étrangère : nom tel qu'écrit, puis sans ce qui est entre parenthèses (« Getafe (Madrid) »), puis son
// nom local (exonymes courants ci-dessous). Seul un lieu habité est retenu (ville, bourg, village, commune), jamais une
// région ni un État (« Massachusetts », « Portugal (national) » restent sans coordonnées). Nominatim, une requête par seconde.
//   Réparation des événements déjà en base : node --env-file=.env.local collecte/geocoder-etranger.mjs [--essai]
import pg from 'pg';
import { pathToFileURL } from 'node:url';
import { poserEspace } from './espace-tache.mjs';

// Nom français -> nom local (Nominatim ne connaît pas toujours l'exonyme).
const EXONYMES = {
  marbourg: 'Marburg', mayence: 'Mainz', treves: 'Trier', aix_la_chapelle: 'Aachen', fribourg_en_brisgau: 'Freiburg im Breisgau',
  ratisbonne: 'Regensburg', brunswick: 'Braunschweig', heidelberg: 'Heidelberg', tubingue: 'Tübingen', gottingue: 'Göttingen',
  wurtzbourg: 'Würzburg', nuremberg: 'Nürnberg', augsbourg: 'Augsburg', hambourg: 'Hamburg', breme: 'Bremen',
  cologne: 'Köln', munich: 'München', francfort: 'Frankfurt am Main', dresde: 'Dresden', leipzig: 'Leipzig', coblence: 'Koblenz',
  lisbonne: 'Lisboa', seville: 'Sevilla', saragosse: 'Zaragoza', barcelone: 'Barcelona', cordoue: 'Córdoba', salamanque: 'Salamanca',
  florence: 'Firenze', venise: 'Venezia', naples: 'Napoli', genes: 'Genova', padoue: 'Padova', bologne: 'Bologna', milan: 'Milano',
  turin: 'Torino', rome: 'Roma', sienne: 'Siena', pise: 'Pisa', varsovie: 'Warszawa', cracovie: 'Kraków', prague: 'Praha',
  vienne: 'Wien', bruges: 'Brugge', gand: 'Gent', anvers: 'Antwerpen', louvain: 'Leuven', la_haye: 'Den Haag', bale: 'Basel',
  geneve: 'Genève', berne: 'Bern', zurich: 'Zürich', londres: 'London', edimbourg: 'Edinburgh', cantorbery: 'Canterbury',
  athenes: 'Athens', copenhague: 'København', stockholm: 'Stockholm', bucarest: 'București', budapest: 'Budapest',
};
const cle = s => String(s).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const HABITE = new Set(['city', 'town', 'village', 'municipality', 'hamlet', 'suburb', 'borough', 'city_district', 'quarter']);
// Parenthèses qui ne précisent pas un lieu (« réseau national ») : la ville devant n'est pas le lieu de l'événement.
const PAS_UN_LIEU = /\b(national|nationale|réseau|reseau|network|online|en ligne|virtual|hybride?)\b/i;

const distanceKm = ([a1, o1], [a2, o2]) => {
  const R = 6371, ra = x => x * Math.PI / 180;
  const h = Math.sin(ra(a2 - a1) / 2) ** 2 + Math.cos(ra(a1)) * Math.cos(ra(a2)) * Math.sin(ra(o2 - o1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
let dernier = 0;
async function nominatim(ville, pays) {
  const attente = dernier + 1100 - Date.now();
  if (attente > 0) await new Promise(ok => setTimeout(ok, attente));
  dernier = Date.now();
  const u = `https://nominatim.openstreetmap.org/search?format=json&limit=1&city=${encodeURIComponent(ville)}&countrycodes=${encodeURIComponent(pays.toLowerCase())}`;
  const j = await (await fetch(u, { headers: { 'User-Agent': 'aux-aguets-collecte/1.0 (https://auxaguets.org)' } })).json();
  const x = j?.[0];
  return x && HABITE.has(x.addresstype) ? [Number(x.lat), Number(x.lon)] : null;
}

/** Coordonnées [lat, lon] d'une ville étrangère, ou [null, null]. */
export async function coordsEtranger(ville, pays) {
  const v = String(ville ?? '').trim();
  if (!v || !pays || pays === 'FR' || PAS_UN_LIEU.test(v)) return [null, null];
  const sans = v.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
  const essais = [...new Set([v, sans, EXONYMES[cle(sans)]].filter(Boolean))];
  let r = null;
  for (const x of essais) {
    try { r = await nominatim(x, pays); if (r) break; } catch { /* réseau : essai suivant */ }
  }
  if (!r) return [null, null];
  // « Măgurele (Bucarest) » : le premier Măgurele venu était à 100 km de Bucarest. Ce qui est entre parenthèses, s'il est
  // trouvé, doit être à moins de 60 km du lieu retenu.
  const entre = (v.match(/\(([^)]*)\)/) ?? [])[1]?.trim();
  if (entre && sans !== v) {
    let ref = null;
    for (const x of [...new Set([entre, EXONYMES[cle(entre)]].filter(Boolean))]) { try { ref = await nominatim(x, pays); if (ref) break; } catch { /* réseau */ } }
    if (ref && distanceKm(r, ref) > 60) return [null, null];
  }
  return r;
}

// ---------------------------------------------------------------- réparation des événements à venir déjà en base
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const essai = process.argv.includes('--essai');
  const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
  await c.connect(); await poserEspace(c);
  const lignes = (await c.query(`select pays, ville, count(*)::int n from app.evenements where not masque and lat is null and not en_ligne
    and coalesce(ville, '') <> '' and coalesce(pays, 'FR') <> 'FR' and coalesce(date_fin, date_debut) >= current_date group by 1, 2 order by 3 desc`)).rows;
  let villes = 0, evts = 0;
  for (const l of lignes) {
    const [lat, lon] = await coordsEtranger(l.ville, l.pays);
    console.log(`${lat == null ? 'non trouvé' : `${lat.toFixed(3)}, ${lon.toFixed(3)}`}`.padEnd(18), l.pays, l.ville, `(${l.n})`);
    if (lat == null) continue;
    villes++; evts += l.n;
    if (!essai) await c.query(`update app.evenements set lat = $3, lon = $4 where lat is null and not en_ligne and pays = $1 and ville = $2
      and coalesce(date_fin, date_debut) >= current_date`, [l.pays, l.ville, Math.round(lat * 1000) / 1000, Math.round(lon * 1000) / 1000]);
  }
  console.log(`${villes} villes situées sur ${lignes.length}, ${evts} événements${essai ? ' (essai, rien écrit)' : ''}.`);
  await c.end();
}
