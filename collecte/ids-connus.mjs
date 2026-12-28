// Écrit la liste des identifiants déjà en base (pour ne pas relire les mêmes pages).
import pg from 'pg';
import fs from 'node:fs';
import { poserEspace } from './espace-tache.mjs';
const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect(); await poserEspace(c);
const r = await c.query('select id from evenements');
fs.writeFileSync(process.argv[2], r.rows.map(x => x.id).join('\n'));
console.log(r.rowCount, 'identifiants connus');
await c.end();
