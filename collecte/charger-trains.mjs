// Charge la table des temps de train dans la base (remplace la précédente). Paires de plus de 8 h ignorées.
import pg from 'pg'; import fs from 'node:fs';
const d = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect();
await c.query('begin');
await c.query('delete from temps_train'); await c.query('delete from gares');
const gares = Object.entries(d.poles);
for (let i = 0; i < gares.length; i += 500) {
  const lot = gares.slice(i, i + 500), v = [], p = [];
  lot.forEach(([id, g], k) => { p.push(`($${k * 4 + 1},$${k * 4 + 2},$${k * 4 + 3},$${k * 4 + 4})`); v.push(id, g.nom, g.lat, g.lon); });
  await c.query(`insert into gares (id, nom, lat, lon) values ${p.join(',')}`, v);
}
const paires = Object.entries(d.minutes).flatMap(([de, m]) => Object.entries(m).filter(([, x]) => x <= 480).map(([a, x]) => [de, a, x]));
for (let i = 0; i < paires.length; i += 5000) {
  const lot = paires.slice(i, i + 5000), v = [], p = [];
  lot.forEach(([de, a, x], k) => { p.push(`($${k * 3 + 1},$${k * 3 + 2},$${k * 3 + 3})`); v.push(de, a, x); });
  await c.query(`insert into temps_train (de, a, minutes) values ${p.join(',')}`, v);
}
await c.query(`insert into temps_train_info (cle, valeur) values ('jour', $1) on conflict (cle) do update set valeur = $1`, [d.jour]);
await c.query('commit');
console.log(gares.length, 'gares,', paires.length, 'temps de trajet chargés (service du', d.jour + ')');
await c.end();
