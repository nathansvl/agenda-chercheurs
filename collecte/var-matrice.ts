// Temps de route de chaque commune du Var vers chaque lieu de sortie (09/12/2026 ; choix et mesure dans ETAT-DE-L-ART.md,
// « Trajets depuis la commune de chacun (Var) »). Écrit src/data/var-trajets.json, lu par le site sans aucun appel réseau.
//
// Incrémental : seuls les lieux absents de la matrice sont demandés. Un lieu est un point arrondi à 3 décimales (environ
// 100 m). Source : serveur de démonstration du projet OSRM (router.project-osrm.org, données © contributeurs OpenStreetMap),
// dans ses conditions : usage raisonnable et non commercial, au plus une requête par seconde (ici une toutes les 5 s),
// requêtes de table de 100 points au plus (50 communes x 50 lieux). Le remplissage complet a pris 12 requêtes ; un passage
// quotidien en demande 0 à 3. Le jour où le volume grossit, la même table se calcule avec un OSRM local sur l'extrait
// Provence-Alpes-Côte d'Azur de Geofabrik (voir la note), sans rien changer au format.
//
// Usage : npx tsx collecte/var-matrice.ts --instantane instantane/agenda-var.bin.gz   (lieux lus dans l'instantané)
//         ESPACE=var npx tsx --env-file=.env.local collecte/var-matrice.ts            (lieux lus dans la base, role_collecte)
//         --a-blanc : liste les lieux à demander sans rien appeler.
import fs from 'node:fs';
import { decoder } from '../src/lib/instantane';
import { poserEspace } from './espace-tache.mjs';

const FICHIER = new URL('../src/data/var-trajets.json', import.meta.url);
const COMMUNES = (JSON.parse(fs.readFileSync(new URL('../src/data/communes-var.json', import.meta.url), 'utf8')) as { communes: { code: string; lat: number; lon: number }[] }).communes;
const SERVEUR = process.env.OSRM_URL ?? 'https://router.project-osrm.org';
const AGENT = 'AuxAguets/1.0 (+https://auxaguets.org ; agenda associatif, non commercial)';
const PAQUET = 50;
const args = process.argv.slice(2);
const aBlanc = args.includes('--a-blanc');

export const cleLieu = (lat: number, lon: number) => `${lat.toFixed(3)},${lon.toFixed(3)}`;

type Matrice = { _source: string; genere_le: string; communes: string[]; lieux: Record<string, (number | null)[]> };
const vide: Matrice = { _source: '', genere_le: '', communes: COMMUNES.map(c => c.code), lieux: {} };
let m: Matrice = fs.existsSync(FICHIER) ? JSON.parse(fs.readFileSync(FICHIER, 'utf8')) : vide;
// Une liste de communes changée invalide tout : on repart de zéro plutôt que de lire des colonnes décalées.
if (m.communes.join() !== vide.communes.join()) { console.log('liste des communes changée : matrice recalculée'); m = vide; }

async function points(): Promise<string[]> {
  const i = args.indexOf('--instantane');
  if (i >= 0) {
    const inst = decoder(fs.readFileSync(args[i + 1]));
    return [...new Set(inst.evenements.filter(e => e.lat != null && e.lon != null).map(e => cleLieu(e.lat!, e.lon!)))];
  }
  const pg = (await import('pg')).default;
  const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP ?? '')}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
  await c.connect();
  await poserEspace(c, 'var');
  const r = await c.query(`select distinct round(lat::numeric, 3) as lat, round(lon::numeric, 3) as lon from app.evenements
    where espace = 'var' and lat is not null and coalesce(date_fin, date_debut) >= current_date - 1`);
  await c.end();
  return r.rows.map(x => cleLieu(Number(x.lat), Number(x.lon)));
}

const pause = (ms: number) => new Promise(r => setTimeout(r, ms));
async function table(src: typeof COMMUNES, dst: string[]): Promise<(number | null)[][]> {
  const coords = [...src.map(c => `${c.lon},${c.lat}`), ...dst.map(k => k.split(',').reverse().join(','))].join(';');
  const s = src.map((_, i) => i).join(';'), d = dst.map((_, i) => i + src.length).join(';');
  const r = await fetch(`${SERVEUR}/table/v1/driving/${coords}?sources=${s}&destinations=${d}&annotations=duration`,
    { headers: { 'User-Agent': AGENT }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) throw new Error(`OSRM ${r.status} : ${(await r.text()).slice(0, 120)}`);
  const j = await r.json() as { code: string; durations: (number | null)[][] };
  if (j.code !== 'Ok') throw new Error('OSRM ' + j.code);
  return j.durations;
}

const tous = await points();
const manquants = tous.filter(k => !m.lieux[k]);
console.log(`${tous.length} lieux, ${manquants.length} à calculer, ${Math.ceil(COMMUNES.length / PAQUET) * Math.ceil(manquants.length / PAQUET)} requêtes`);
if (aBlanc || !manquants.length) process.exit(0);
let requetes = 0;
try {
  for (let j = 0; j < manquants.length; j += PAQUET) {
    const lot = manquants.slice(j, j + PAQUET);
    const col: (number | null)[][] = lot.map(() => []);
    for (let i = 0; i < COMMUNES.length; i += PAQUET) {
      if (requetes++) await pause(5000);
      const d = await table(COMMUNES.slice(i, i + PAQUET), lot);
      d.forEach((ligne, a) => ligne.forEach((sec, b) => { col[b][i + a] = sec == null ? null : Math.max(5, Math.round(sec / 60 / 5) * 5); }));
    }
    lot.forEach((k, b) => { m.lieux[k] = col[b]; });
  }
} finally {
  // Ce qui est calculé est gardé, même si un appel échoue en route : le passage suivant reprend.
  m._source = `Temps de route en voiture, OSRM (${SERVEUR.replace(/^https:\/\//, '')}), données © contributeurs OpenStreetMap (ODbL). Arrondi à 5 min.`;
  m.genere_le = new Date().toISOString();
  fs.writeFileSync(FICHIER, JSON.stringify(m));
  console.log(`${requetes} requêtes, ${Object.keys(m.lieux).length} lieux dans la matrice, ${(fs.statSync(FICHIER).size / 1024).toFixed(0)} Ko`);
}
