// Ponts entre disciplines (F7, F9), avec le rôle role_collecte.
//   node collecte/ponts.mjs lister sujets.json     : sujets qui n'ont pas encore de ponts (mots seuls, sans personne)
//   node collecte/ponts.mjs importer ponts.json    : [{ "mot_source": "...", "discipline": "...", "equivalent": "..." }, ...]
import pg from 'pg';
import fs from 'node:fs';
import { poserEspace } from './espace-tache.mjs';

const [action, fichier] = process.argv.slice(2);
const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect(); await poserEspace(c);
if (action === 'lister') {
  const r = await c.query('select mot from app.sujets_sans_pont() order by nb desc limit 200');
  fs.writeFileSync(fichier, JSON.stringify(r.rows.map(x => x.mot), null, 1));
  console.log(r.rowCount, 'sujets sans pont');
} else if (action === 'importer') {
  const ponts = JSON.parse(fs.readFileSync(fichier, 'utf8'));
  let n = 0;
  for (const p of ponts) {
    if (!p.mot_source || !p.discipline || !p.equivalent || p.equivalent.length > 80) continue;
    const r = await c.query(`insert into ponts (mot_source, discipline, equivalent, langue) values ($1,$2,$3,$4) on conflict do nothing`,
      [p.mot_source.trim(), p.discipline.trim().toLowerCase(), p.equivalent.trim(), p.langue ?? 'fr']);
    n += r.rowCount;
  }
  console.log(n, 'ponts ajoutés');
} else console.log('action : lister ou importer');
await c.end();
