// Nombre de combinaisons (sujet et disciplines déclarées, ou domaine) qui n'ont encore AUCUN jugement (P4-01, 02/12/2026).
// La tâche des jugements toutes les 30 minutes (empreintes.yml) s'arrête aussitôt s'il vaut 0. Lecture minimale dans Neon :
// les textes des sujets (app.sujets_a_juger) et la liste des clés déjà jugées (distinct), rien de personnel.
import pg from 'pg';
import { cleJugement, contexteDisciplines, cleSujet } from '../src/lib/tri';
import { poserEspace } from './espace-tache.mjs';

const url = process.env.JUGER_URL
  || `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP ?? '')}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full`;
const c = new pg.Client({ connectionString: url });
await c.connect(); await poserEspace(c);
const jugees = new Set((await c.query('select distinct sujet from app.jugements')).rows.map(r => r.sujet as string));
const sujets = (await c.query('select texte, domaine, disciplines from app.sujets_a_juger()')).rows as { texte: string; domaine: boolean; disciplines: string | null }[];
await c.end();
const manquantes = new Set(sujets.filter(s => cleSujet(s.texte).length >= 2 && cleSujet(s.texte).length <= 120)
  .map(s => cleJugement({ mot: s.texte, domaine: s.domaine }, contexteDisciplines(s.disciplines ?? '')))
  .filter(k => !jugees.has(k)));
console.log(manquantes.size);
