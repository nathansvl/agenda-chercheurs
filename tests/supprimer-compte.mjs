// Supprime un compte réel et toutes ses données, comme le bouton « Supprimer mon compte » (api/supprimer.ts), sans mail.
// Usage : node --env-file=.env.local tests/supprimer-compte.mjs adresse@exemple.org
import pg from 'pg';
const email = String(process.argv[2] ?? '').toLowerCase();
if (!email.includes('@')) { console.error('adresse manquante'); process.exit(1); }
const url = r => `postgresql://${r}:${encodeURIComponent(process.env[r.toUpperCase() + '_MDP'])}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full`;
const a = new pg.Client({ connectionString: url('role_auth') }); const p = new pg.Client({ connectionString: url('role_app') });
await a.connect(); await p.connect();
const u = (await a.query('select id from "user" where lower(email) = $1', [email])).rows;
if (!u.length) console.log('aucun compte pour', email);
for (const { id } of u) {
  await p.query('begin'); await p.query("select set_config('app.user_id',$1,true), set_config('app.espace', 'chercheurs', true)", [id]);
  await p.query('select app.oublier_moi()');
  const n = {};
  for (const t of ['avis', 'gouts', 'ponts_gardes', 'mots_cles', 'personnes', 'jetons_agenda', 'envois', 'classements', 'classements_demandes', 'profils']) n[t] = (await p.query(`delete from ${t} where user_id = $1`, [id])).rowCount;
  // 049 (espaces) : les lignes des autres espaces (Var) aussi, invisibles des règles par ligne de l'espace courant.
  await p.query('select app.supprimer_mes_donnees()');
  await p.query('commit');
  await a.query('delete from "session" where "userId" = $1', [id]);
  await a.query('delete from verification where value like $1', ['%"email":' + JSON.stringify(email) + '%']);
  await a.query('delete from "account" where "userId" = $1', [id]);
  await a.query('delete from "user" where id = $1', [id]);
  console.log('compte supprimé :', email, JSON.stringify(n));
}
await a.end(); await p.end();
