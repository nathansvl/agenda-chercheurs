// Nombre de sujets sans empreinte (sans charger le modèle) : la tâche des empreintes s'arrête aussitôt s'il vaut 0.
import pg from 'pg';
import { poserEspace } from '../espace-tache.mjs';
const url = process.env.EMPREINTES_URL || `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full`;
const c = new pg.Client({ connectionString: url });
await c.connect(); await poserEspace(c);
// Même clé que calculer.mjs et le site (cleSujet). Le modèle est celui de collecte/empreintes/modele.mjs (MODELE).
const cle = s => String(s).trim().replace(/\s+/g, ' ').toLowerCase();
const connus = new Set((await c.query(`select cle from app.empreintes where genre = 'sujet' and modele = 'e5-small'`)).rows.map(r => r.cle));
const n = (await c.query('select texte from app.sujets_a_empreinter()')).rows.map(r => cle(r.texte)).filter(k => k.length >= 2 && k.length <= 120 && !connus.has(k)).length;
await c.end();
console.log(n);
