// Verse les signalements « à vérifier » dans les sources relues chaque semaine (021). Un agenda entier y reste ; la page
// d'un événement isolé est lue une fois (elle ne change plus ensuite, donc ne coûte plus rien). Rien n'est publié sans
// passer par l'extraction puis la relecture par Opus, comme toute source.
//   node collecte/signalements.mjs
import pg from 'pg';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { poserEspace } from './espace-tache.mjs';
const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect(); await poserEspace(c);
const lignes = (await c.query(`select id, lien, note, genre from app.signalements where statut = 'a_verifier' and lien like 'http%' order by id limit 200`)).rows;
const sources = lignes.map(s => ({ url: s.lien, nom: (s.note || '').slice(0, 80) || (s.genre === 'source' ? 'Agenda signalé' : 'Événement signalé'), zone: '', decouverte_par: s.genre === 'source' ? 'signalement-agenda' : 'signalement-evenement' }));
if (sources.length) {
  fs.mkdirSync('travail', { recursive: true });
  fs.writeFileSync('travail/signalements.json', JSON.stringify(sources));
  execFileSync('node', ['collecte/relire-sources.mjs', '--ajouter', 'travail/signalements.json'], { stdio: 'inherit' });
  await c.query(`update app.signalements set statut = 'source_ajoutee' where id = any($1)`, [lignes.map(s => s.id)]);
}
// Les signalements sans lien (une simple description) restent à lire à la main.
const sansLien = (await c.query(`select count(*)::int n from app.signalements where statut = 'a_verifier'`)).rows[0].n;
console.log(`${sources.length} signalements versés dans les sources ; ${sansLien} sans lien restent à lire à la main.`);
await c.end();
