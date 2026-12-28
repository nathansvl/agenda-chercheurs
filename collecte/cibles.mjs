// Prépare cibles.json pour la recherche par l'IA : zones, noms suivis (sans qui les suit), événements déjà connus.
import pg from 'pg';
import fs from 'node:fs';
import { poserEspace } from './espace-tache.mjs';
const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect(); await poserEspace(c);
const noms = (await c.query('select nom from app.noms_suivis() order by nb desc limit 60')).rows.map(r => r.nom);
const deja = (await c.query("select id, titre, to_char(date_debut,'YYYY-MM-DD') date from evenements where date_debut >= current_date - 7")).rows;
const zone = process.env.ZONE ?? '';
const sources_connues = (await c.query("select url from sources where actif")).rows.map(r => r.url);
const aujourdhui = new Date().toISOString().slice(0, 10);
const fin = new Date(); fin.setUTCFullYear(fin.getUTCFullYear() + 1);
fs.writeFileSync(process.argv[2], JSON.stringify({ aujourdhui, jusqua: fin.toISOString().slice(0, 10), zone, noms: zone ? [] : noms, deja, sources_connues }, null, 1));
console.log(zone || '(personnes suivies)', ':', noms.length, 'noms suivis,', deja.length, 'événements connus');
await c.end();
