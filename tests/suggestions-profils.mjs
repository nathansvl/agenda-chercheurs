// Usage : node --env-file=.env.local tests/suggestions-profils.mjs <dossier hors dépôt> ; écrit <dossier>/profils.json, lu par
// tests/suggestions-mesurer.ts et tests/suggestions-seuil.ts. Lecture seule (transaction read only), aucun identifiant gardé.
// Lecture seule des profils réels (chercheurs) pour mesurer les suggestions : aucun identifiant ni adresse gardé.
import pg from 'pg';
import fs from 'node:fs';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED });
await c.connect();
await c.query('begin transaction read only');
await c.query('set search_path to app, public');
const p = (await c.query(`select p.user_id, p.discipline, p.langue from profils p where p.espace = 'chercheurs'`)).rows;
const m = (await c.query(`select user_id, mot, expansions, proches from mots_cles where liste = 'privilegier' and espace = 'chercheurs' order by id`)).rows;
const cles = [...new Set(m.map(x => x.mot.trim().replace(/\s+/g, ' ').toLowerCase()))];
const v = (await c.query(`select cle, vecteur from empreintes where genre = 'sujet' and modele = 'e5-small' and cle = any($1)`, [cles])).rows;
const ponts = (await c.query(`select mot_source, discipline, equivalent from ponts where app.cle_sujet(mot_source) = any(select app.cle_sujet(x) from unnest($1::text[]) x)`, [m.map(x => x.mot)])).rows;
await c.query('rollback'); await c.end();
const profils = p.map((x, i) => ({ id: 'R' + String(i + 1).padStart(2, '0'), discipline: x.discipline, langue: x.langue,
  sujets: m.filter(y => y.user_id === x.user_id).map(y => ({ mot: y.mot, expansions: y.expansions ?? [], proches: y.proches ?? [] })) }));
fs.writeFileSync(process.argv[2] + '/profils.json', JSON.stringify({ profils, vecteurs: Object.fromEntries(v.map(x => [x.cle, Buffer.from(x.vecteur).toString('base64')])), ponts }, null, 1));
console.log(profils.length, 'profils,', m.length, 'sujets,', v.length, 'empreintes,', ponts.length, 'ponts');
