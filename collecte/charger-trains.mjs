// Charge la table des temps de train dans la base (remplace la précédente). Paires de plus de 8 h ignorées.
import pg from 'pg'; import fs from 'node:fs';
const d = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
// 30/11/2026 (C7) : une table trop petite (flux SNCF qui ne couvre pas le jour choisi, fichier tronqué) est refusée AVANT
// toute suppression : au moins 1 000 gares et 500 000 trajets (1 512 gares et 1,5 million de trajets le 27/11/2026), et au
// moins 70 % de ce qui est déjà en base. Code de sortie 2, la table en place reste intacte.
const MIN_GARES = 1000, MIN_TRAJETS = 500000, PART_MIN = 0.7;
const gares = Object.entries(d.poles ?? {});
const paires = Object.entries(d.minutes ?? {}).flatMap(([de, m]) => Object.entries(m).filter(([, x]) => x <= 480).map(([a, x]) => [de, a, x]));
const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect();
const avant = (await c.query('select (select count(*) from gares)::int gares, (select count(*) from temps_train)::int trajets')).rows[0];
if (gares.length < Math.max(MIN_GARES, avant.gares * PART_MIN) || paires.length < Math.max(MIN_TRAJETS, avant.trajets * PART_MIN)) {
  console.error(`Table refusée : ${gares.length} gares et ${paires.length} trajets (service du ${d.jour}), contre ${avant.gares} gares et ${avant.trajets} trajets en base ; minimum ${MIN_GARES} gares, ${MIN_TRAJETS} trajets et ${PART_MIN * 100} % de l'existant. Rien n'est effacé.`);
  await c.end(); process.exit(2);
}
await c.query('begin');
await c.query('delete from temps_train'); await c.query('delete from gares');
for (let i = 0; i < gares.length; i += 500) {
  const lot = gares.slice(i, i + 500), v = [], p = [];
  lot.forEach(([id, g], k) => { p.push(`($${k * 4 + 1},$${k * 4 + 2},$${k * 4 + 3},$${k * 4 + 4})`); v.push(id, g.nom, g.lat, g.lon); });
  await c.query(`insert into gares (id, nom, lat, lon) values ${p.join(',')}`, v);
}
for (let i = 0; i < paires.length; i += 5000) {
  const lot = paires.slice(i, i + 5000), v = [], p = [];
  lot.forEach(([de, a, x], k) => { p.push(`($${k * 3 + 1},$${k * 3 + 2},$${k * 3 + 3})`); v.push(de, a, x); });
  await c.query(`insert into temps_train (de, a, minutes) values ${p.join(',')}`, v);
}
await c.query(`insert into temps_train_info (cle, valeur) values ('jour', $1) on conflict (cle) do update set valeur = $1`, [d.jour]);
await c.query('commit');
console.log(gares.length, 'gares,', paires.length, 'temps de trajet chargés (service du', d.jour + ')');
await c.end();
