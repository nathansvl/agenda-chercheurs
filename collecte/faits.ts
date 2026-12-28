// E6 (passe à l'aveugle C2, 21/12/2026) : relève par règles, dans le texte déjà collecté de chaque page source, l'horaire,
// l'inscription et son lien, le prix, le lien de visio et, pour un appel, la date et le lieu de la journée
// (src/lib/faits-pratiques.ts). Gratuit, sans IA, sans aucune requête vers les sites : seulement le texte déjà en base.
// Écrit dans la colonne faits (migration 066), que l'import ne touche pas ; le site fusionne l'heure et le prix à la lecture.
// Usage : npx tsx --env-file=.env.local collecte/faits.ts [--tout] [--essai]
//   --tout  : relit toutes les fiches à venir (après un changement des règles) ; sinon, seulement celles jamais lues ;
//   --essai : n'écrit rien, affiche ce qui serait écrit.
import pg from 'pg';
import { lireFaits } from '../src/lib/faits-pratiques';
import { poserEspace } from './espace-tache.mjs';

const tout = process.argv.includes('--tout'), essai = process.argv.includes('--essai');
const c = new pg.Client({ connectionString: process.env.ROLE_COLLECTE_MDP
  ? `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full`
  : process.env.DATABASE_URL });
await c.connect();
await poserEspace(c, 'chercheurs');
if (!(await c.query(`select 1 from information_schema.columns where table_schema = 'app' and table_name = 'evenements' and column_name = 'faits'`)).rowCount) {
  console.log('Colonne faits absente (migration 066 pas encore appliquée) : rien à faire.');
  await c.end(); process.exit(0);
}
const evts = (await c.query(`select id, titre, type, source, texte_source, resume, acces, jauge, lien, to_char(date_debut,'YYYY-MM-DD') date_debut,
    to_char(date_fin,'YYYY-MM-DD') date_fin, to_char(date_limite,'YYYY-MM-DD') date_limite, array(select to_char(s,'YYYY-MM-DD') from unnest(seances) s order by s) seances,
    heure_debut, prix, gratuit, lieu, ville, en_ligne, visio, coalesce(faits, '{}'::jsonb) ? 'page' faits_page
  from app.evenements where espace = 'chercheurs' and not masque and ${tout ? 'true' : 'faits_lus_le is null'}
    and (coalesce(date_fin, date_debut) >= current_date or date_limite >= current_date)`)).rows;
const compte: Record<string, number> = {};
const ids: string[] = [], faits: string[] = [];
let gardees = 0;
for (const e of evts) {
  // D8 (22/12/2026) : une fiche sans texte en base dont la page ou le message a été lu (collecte/faits-pages.ts,
  // collecte/listes-faits.mjs, collecte/importer-json.mjs) garde les faits qui en ont été tirés.
  // F3 (passe C3, 24/12/2026) : une fiche avec texte dont la page a aussi été relue (sciencesconf : la description du portail
  // ne dit rien de l'inscription, la page d'accueil du colloque si) garde elle aussi les faits de sa page.
  if (e.faits_page) { gardees++; continue; }
  const f = lireFaits(e);
  for (const k of Object.keys(f)) compte[k] = (compte[k] ?? 0) + 1;
  ids.push(e.id); faits.push(JSON.stringify(f));
  if (essai && Object.keys(f).length && Math.random() < 0.01) console.log(e.id, JSON.stringify(f));
}
if (!essai) for (let i = 0; i < ids.length; i += 500) {
  // Les faits déjà posés par le dédoublonnage (collecte/doublons.ts : heure, lieu d'un appel) sont gardés ; une relecture
  // remplace les siens, y compris en les effaçant (D13, 22/12/2026 : un prix faux restait quand la relecture n'en trouvait plus).
  await c.query(`update app.evenements e set faits = (coalesce(e.faits, '{}'::jsonb) - 'prix' - 'gratuit' - 'inscription' - 'inscription_lien' - 'visio_lien' - 'journee_debut' - 'journee_fin' - 'inscription_avant' - 'visio_demande' - 'visio_contact') || v.f, faits_lus_le = now()
    from (select unnest($1::text[]) id, unnest($2::jsonb[]) f) v where e.id = v.id`, [ids.slice(i, i + 500), faits.slice(i, i + 500)]);
}
console.log(`${evts.length - gardees} fiches lues (${gardees} gardent les faits de leur page)${essai ? ' (essai, rien écrit)' : ''} : ${Object.entries(compte).map(([k, n]) => `${k} ${n}`).join(', ') || 'aucun fait'}.`);
await c.end();
