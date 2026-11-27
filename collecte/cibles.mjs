// Prépare cibles.json pour la recherche par l'IA : zones, noms suivis (sans qui les suit), événements déjà connus.
import pg from 'pg';
import fs from 'node:fs';
const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect();
const noms = (await c.query('select nom from app.noms_suivis() order by nb desc limit 60')).rows.map(r => r.nom);
const deja = (await c.query("select id, titre, to_char(date_debut,'YYYY-MM-DD') date from evenements where date_debut >= current_date - 7")).rows;
const zones = (process.env.ZONES ?? 'Lyon,Saint-Étienne,Grenoble,Clermont-Ferrand').split(',');
fs.writeFileSync(process.argv[2], JSON.stringify({ zones, noms, deja }, null, 1));
console.log(zones.length, 'zones,', noms.length, 'noms suivis,', deja.length, 'événements connus');
await c.end();
