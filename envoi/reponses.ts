// Passe 3 des tests à l'aveugle (01/12/2026, P3-21) : un mail court quand une réponse est publiée à une question posée dans
// « Mes questions et retours » (case « Me prévenir par mail », cochée par défaut ; migration 035). Un mail par personne et
// par passage, avec le lien brut vers la page, jamais le texte de la question ni de la réponse. Rôle role_envoi.
// La réponse est publiée en remplissant la colonne reponse de app.retours ; ce script passe avec le mail de la semaine.
// Usage : npx tsx --env-file=.env.local envoi/reponses.ts [--sans-envoi]
//   --sans-envoi : affiche les mails sans rien envoyer ni noter. MAIL_MODE=fichier : écrit les mails dans .mails/.
import pg from 'pg';
import { envoyer } from '../src/lib/mail';
import { type Langue } from '../src/i18n';
import { rendreMailReponse } from './gabarit-reponse';
import { poserEspace } from '../collecte/espace-tache.mjs';

const sansEnvoi = process.argv.includes('--sans-envoi');
const SITE = (process.env.SITE_URL ?? process.env.BETTER_AUTH_URL ?? 'https://auxaguets.org').replace(/\/$/, '');
const LANGUES = ['fr', 'en', 'de', 'es', 'it'];

const c = new pg.Client({ connectionString: `postgresql://role_envoi:${encodeURIComponent(process.env.ROLE_ENVOI_MDP!)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect(); await poserEspace(c);

// Tolérant à l'absence de la migration 035 : rien à faire, sortie normale.
const col = await c.query(`select 1 from information_schema.columns where table_schema = 'app' and table_name = 'retours' and column_name = 'prevenu_le'`);
if (!col.rowCount) { console.log('reponses : migration 035 absente, aucun mail.'); await c.end(); process.exit(0); }

const lignes = (await c.query(`select r.id, r.user_id, u.email, coalesce(p.langue, 'fr') langue, to_char(r.cree_le at time zone 'Europe/Paris', 'YYYY-MM-DD') le
  from app.retours r join auth."user" u on u.id = r.user_id left join app.profils p on p.user_id = r.user_id
  where r.prevenir and r.reponse <> '' and r.prevenu_le is null order by r.user_id, r.cree_le`)).rows as { id: string; user_id: string; email: string; langue: string; le: string }[];

const parPersonne = new Map<string, typeof lignes>();
for (const l of lignes) { if (!parPersonne.has(l.user_id)) parPersonne.set(l.user_id, []); parPersonne.get(l.user_id)!.push(l); }

let envoyes = 0;
const echecs: string[] = [];
for (const [userId, qs] of parPersonne) {
  const langue = (LANGUES.includes(qs[0].langue) ? qs[0].langue : 'fr') as Langue;
  const mail = rendreMailReponse(langue, qs.map(q => q.le), SITE);
  if (sansEnvoi) { console.log(`--- ${qs[0].email} (${langue})\n${mail.objet}\n${mail.texte}`); continue; }
  // Réservé AVANT l'envoi (comme le mail de la semaine) : jamais deux mails pour la même réponse ; rendu si l'envoi échoue.
  const ids = (await c.query('update app.retours set prevenu_le = now() where id = any($1::bigint[]) and prevenu_le is null returning id', [qs.map(q => q.id)])).rows.map(r => r.id);
  if (!ids.length) continue;
  try {
    await envoyer({ a: qs[0].email, ...mail });
    envoyes++;
  } catch (e) {
    echecs.push(userId);
    console.error(`reponses : envoi en échec (${(e as Error).message}), repris au prochain passage.`);
    await c.query('update app.retours set prevenu_le = null where id = any($1::bigint[])', [ids]);
  }
}
console.log(`reponses : ${envoyes} mail(s) envoyé(s) pour ${lignes.length} réponse(s) publiée(s)${echecs.length ? `, ${echecs.length} en échec` : ''}.`);
await c.end();
if (echecs.length) process.exit(1);
