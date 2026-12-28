// Faits du Var relus à la source (V3, 28/12/2026), en deux temps autour de collecte/var_faits.py :
//   node --env-file=.env.local collecte/var-faits.mjs liste <fiches.json>
//       sorties à venir du Var des sources relues (Olbia, Châteauvallon-Liberté, DATAtourisme), lecture seule ;
//   node --env-file=.env.local collecte/var-faits.mjs ecrire <faits.jsonl> <sauvegarde.json> [--essai]
//       sauvegarde d'abord la colonne faits des lignes touchées (identifiant, faits, faits_lus_le) dans <sauvegarde.json>,
//       puis fusionne les faits lus (clés horaires, jours_semaine, prix, gratuit) ; --essai : compte sans écrire.
// Retour arrière : sauvegarde-fiches/restaurer-v3-faits.mjs <sauvegarde.json>. Espace var seulement, jamais les chercheurs.
import pg from 'pg';
import fs from 'node:fs';
import { poserEspace } from './espace-tache.mjs';

const [action, f1, f2] = process.argv.slice(2);
const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP ?? '')}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect();
await poserEspace(c, 'var');
const SOURCES = ['culture-c37', 'culture-c29', 'datatourisme'];
const CLES = new Set(['horaires', 'jours_semaine', 'prix', 'gratuit']);

if (action === 'liste') {
  const r = await c.query(`select id, source, lien from app.evenements where espace = 'var' and id like 'var-%' and not masque
      and source = any($1) and lien ~ '^https?://' and coalesce(date_fin, date_debut) >= current_date order by source, id`, [SOURCES]);
  fs.writeFileSync(f1, JSON.stringify(r.rows));
  console.log(`${r.rowCount} fiches à relire (${SOURCES.join(', ')}).`);
} else if (action === 'ecrire') {
  const essai = process.argv.includes('--essai');
  const lignes = fs.readFileSync(f1, 'utf8').split('\n').filter(l => l.trim()).map(l => JSON.parse(l))
    .map(o => ({ id: o.id, f: Object.fromEntries(Object.entries(o.faits ?? {}).filter(([k]) => CLES.has(k))) }))
    .filter(o => o.id?.startsWith('var-') && Object.keys(o.f).length);
  const ids = lignes.map(o => o.id);
  const avant = (await c.query(`select id, faits, to_char(faits_lus_le, 'YYYY-MM-DD"T"HH24:MI:SS.USOF') faits_lus_le
      from app.evenements where espace = 'var' and id = any($1::text[])`, [ids])).rows;
  if (avant.length !== ids.length) console.log(`${ids.length - avant.length} identifiants absents de la base, ignorés.`);
  const connus = new Set(avant.map(r => r.id));
  const aEcrire = lignes.filter(o => connus.has(o.id));
  if (!essai) {
    if (!f2) { console.error('Sauvegarde obligatoire : var-faits.mjs ecrire <faits.jsonl> <sauvegarde.json>'); process.exit(2); }
    if (fs.existsSync(f2)) { console.error(`${f2} existe déjà : une sauvegarde n'est jamais écrasée.`); process.exit(2); }
    fs.writeFileSync(f2, JSON.stringify(avant));
    for (let i = 0; i < aEcrire.length; i += 300) {
      const b = aEcrire.slice(i, i + 300);
      await c.query(`update app.evenements e set faits = coalesce(e.faits, '{}'::jsonb) || v.f
        from (select unnest($1::text[]) id, unnest($2::jsonb[]) f) v where e.id = v.id and e.espace = 'var'`, [b.map(o => o.id), b.map(o => JSON.stringify(o.f))]);
    }
  }
  const compte = {};
  for (const o of aEcrire) for (const k of Object.keys(o.f)) compte[k] = (compte[k] ?? 0) + 1;
  console.log(`${aEcrire.length} fiches ${essai ? 'à écrire (essai, rien écrit)' : `écrites, sauvegarde dans ${f2}`} : ${Object.entries(compte).map(([k, n]) => `${k} ${n}`).join(', ')}.`);
} else console.log('Usage : var-faits.mjs liste <fiches.json> | ecrire <faits.jsonl> <sauvegarde.json> [--essai]');
await c.end();
