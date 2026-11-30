// Pose les étiquettes de tri (Sonnet 5.5) sur les événements qui n'en ont pas, par lots de 15. Rôle role_collecte.
// Usage : npx tsx --env-file=.env.local collecte/etiqueter.ts [--tout]
import pg from 'pg';
import { etiqueterEvenements } from '../src/lib/ia';
import { normaliser } from '../src/lib/tri';

const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP!)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect();
const evts = (await c.query(`select id, titre, resume, themes, disciplines from evenements
  where ${process.argv.includes('--tout') ? 'true' : 'etiquete_le is null'} and coalesce(date_limite, date_fin, date_debut) >= current_date order by ajoute_le limit 400`)).rows;   // garde-fou de coût (30/11/2026) : 400 au plus par passage
let n = 0;
for (let i = 0; i < evts.length; i += 15) {
  const lot = evts.slice(i, i + 15);
  try {
    for (const r of await etiqueterEvenements(lot)) {
      if (!lot.some(e => e.id === r.id)) continue;
      const etiq = [...new Set(r.etiquettes.map(normaliser).filter(x => x.length > 2))].slice(0, 30);
      await c.query('update evenements set etiquettes = $2, etiquete_le = now() where id = $1', [r.id, etiq]);
      n++;
    }
  } catch (e) { console.error('lot', i, (e as Error).message); }
}
console.log(`${n} événements étiquetés sur ${evts.length}`);
await c.end();
