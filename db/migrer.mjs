// Applique les migrations dans l'ordre et crée les rôles de connexion.
// Usage : node --env-file=.env.local db/migrer.mjs
// Les mots de passe des rôles sont lus dans .env.local (ROLE_*_MDP) ; absents, ils sont générés et ajoutés au fichier.
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

import { fileURLToPath } from 'node:url';
const ici = path.dirname(fileURLToPath(import.meta.url));
const racine = path.resolve(ici, '..');
const envFichier = path.join(racine, '.env.local');
const proprio = process.env.DATABASE_URL_UNPOOLED;
if (!proprio) { console.error('DATABASE_URL_UNPOOLED absent'); process.exit(1); }

const roles = ['role_auth', 'role_app', 'role_collecte', 'role_envoi'];
const ajouts = [];
for (const r of roles) {
  const cle = r.toUpperCase() + '_MDP';
  if (!process.env[cle]) {
    process.env[cle] = crypto.randomBytes(24).toString('base64url');
    ajouts.push(`${cle}="${process.env[cle]}"`);
  }
}
if (ajouts.length) fs.appendFileSync(envFichier, '\n' + ajouts.join('\n') + '\n');

const c = new pg.Client({ connectionString: proprio });
await c.connect();
await c.query(`create table if not exists public.migrations (nom text primary key, le timestamptz not null default now())`);

for (const r of roles) {
  const mdp = process.env[r.toUpperCase() + '_MDP'];
  const existe = (await c.query('select 1 from pg_roles where rolname = $1', [r])).rowCount > 0;
  const sql = existe
    ? `alter role ${r} with password ${c.escapeLiteral(mdp)}`
    : `create role ${r} with login nobypassrls nocreatedb nocreaterole password ${c.escapeLiteral(mdp)}`;
  await c.query(sql);
  console.log(`${existe ? 'mis à jour' : 'créé'} : ${r}`);
}

const dossier = path.join(ici, 'migrations');
for (const f of fs.readdirSync(dossier).filter(f => f.endsWith('.sql')).sort()) {
  const deja = (await c.query('select 1 from public.migrations where nom = $1', [f])).rowCount > 0;
  if (deja && !process.argv.includes('--rejouer')) { console.log('déjà appliquée :', f); continue; }
  await c.query('begin');
  try {
    await c.query(fs.readFileSync(path.join(dossier, f), 'utf8'));
    await c.query('insert into public.migrations (nom) values ($1) on conflict (nom) do update set le = now()', [f]);
    await c.query('commit');
    console.log('appliquée :', f);
  } catch (e) {
    await c.query('rollback');
    console.error('ÉCHEC', f, ':', e.message);
    process.exit(1);
  }
}
await c.end();
