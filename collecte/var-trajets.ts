// Temps de trajet des sorties d'un espace grand public depuis son centre (Hyères pour le Var), étape V3 du 08/12/2026.
// Usage : ESPACE=var npx tsx --env-file=.env.local collecte/var-trajets.ts
// Même calcul que le tri des chercheurs : tempsEstime(km, 'voiture') de src/lib/lieux.ts (10 min + km x 1,25 à 80 km/h)
// et tempsTrainDepuis() de src/lib/tri.ts (vrais horaires SNCF, gares à moins de 20 km de chaque bout) ; trajet_min garde le
// plus court des deux. Une sortie sans coordonnées garde trajet_min vide et reste visible.
// LOG19 (revue du 14/12/2026) : le masquage se jugeait sur la distance à Hyères (rayon_min), alors que 46 des 153 communes
// de départ proposées sont elles-mêmes à plus d'une heure d'Hyères : un abonné de Callas ou d'Aups ne voyait que des sorties
// autour d'Hyères. Une sortie n'est plus masquée que si elle est à plus de rayon_min de TOUTES les communes de départ
// (src/data/communes-var.json) ; le tri par trajet depuis le départ de la personne fait le reste. trajet_min reste compté
// depuis Hyères (mail général, statistiques). Seul un masque posé pour la distance est levé (ancien trajet_min au-delà de
// rayon_min) : un masque posé à la main (France Travail, 14/12/2026) n'est jamais retiré par ce script.
import pg from 'pg';
import fs from 'node:fs';
import { tempsEstime, distanceKm } from '../src/lib/lieux';
import { tempsTrainDepuis } from '../src/lib/tri';
import { COMMUNES } from '../src/lib/var-trajets';

const ESPACE = (process.env.ESPACE ?? '').trim();
if (!ESPACE || ESPACE === 'chercheurs') { console.error('ESPACE doit nommer un espace grand public (ESPACE=var).'); process.exit(1); }
const conf = JSON.parse(fs.readFileSync(new URL('../src/data/espaces.json', import.meta.url), 'utf8'))[ESPACE];
const centre = { lat: conf.centre.lat as number, lon: conf.centre.lon as number };
const max = Number(conf.rayon_min ?? 60);

const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP ?? '')}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect();
await c.query('set search_path to app, public');
await c.query("select set_config('app.espace', $1, false)", [ESPACE]);
const train = await tempsTrainDepuis(c as unknown as pg.PoolClient, centre);
const r = await c.query(`select id, lat, lon, trajet_min, masque from evenements
  where espace = $1 and (coalesce(date_fin, date_debut) >= current_date - 1 or exists (select 1 from unnest(seances) s where s >= current_date - 1))`, [ESPACE]);
/** Temps en voiture depuis la commune de départ la plus proche (minutes). */
const depuisLePlusProche = (lat: number, lon: number) => Math.min(...COMMUNES.map(m => tempsEstime(distanceKm(m, { lat, lon }), 'voiture')));
let calcules = 0, parTrain = 0, horsZone = 0, sansLieu = 0, changes = 0;
for (const e of r.rows) {
  let t: number | null = null;
  if (e.lat != null && e.lon != null) {
    const km = distanceKm(centre, { lat: e.lat, lon: e.lon });
    const voiture = tempsEstime(km, 'voiture');
    const tr = train ? train(e.lat, e.lon) : undefined;
    t = tr != null && tr < voiture ? tr : voiture;
    if (tr != null && tr < voiture) parTrain++;
    calcules++;
  } else sansLieu++;
  const loin = e.lat != null && e.lon != null && depuisLePlusProche(e.lat, e.lon) > max;
  const ancienParDistance = e.masque && e.trajet_min != null && e.trajet_min > max;
  const masque = loin || (e.masque && !ancienParDistance);
  if (loin) horsZone++;
  if (t !== e.trajet_min || masque !== e.masque) {
    await c.query('update evenements set trajet_min = $2, masque = $3 where id = $1', [e.id, t, masque]);
    changes++;
  }
}
console.log(`${ESPACE} : ${r.rowCount} sorties à venir, ${calcules} trajets calculés (${parTrain} plus courts en train), ${sansLieu} sans coordonnées, ${horsZone} masquées à plus de ${max} min de toute commune de départ, ${changes} lignes modifiées.`);
await c.end();
