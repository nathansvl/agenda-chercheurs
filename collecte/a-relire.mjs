// Liste les événements Calenda à relire (titre tronqué par l'ancienne collecte).
import pg from 'pg'; import fs from 'node:fs';
import { poserEspace } from './espace-tache.mjs';
const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect(); await poserEspace(c);
const r = await c.query("select id from evenements where source = 'calenda' and (titre like '%...' or titre like '%…') and coalesce(date_limite, date_fin, date_debut) >= current_date");
fs.writeFileSync(process.argv[2], r.rows.map(x => x.id).join('\n')); console.log(r.rowCount, 'à relire'); await c.end();
