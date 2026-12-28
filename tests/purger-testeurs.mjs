// Supprime les comptes de test (adresses @exemple.org) et toutes leurs données. Les retours restent, sans lien avec eux.
import pg from 'pg';
const url = r => `postgresql://${r}:${encodeURIComponent(process.env[r.toUpperCase() + '_MDP'])}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full`;
const a = new pg.Client({ connectionString: url('role_auth') }); const p = new pg.Client({ connectionString: url('role_app') });
await a.connect(); await p.connect();
const ids = (await a.query(`select id from "user" where email like '%@exemple.org'`)).rows.map(r => r.id);
for (const id of ids) {
  await p.query('begin'); await p.query("select set_config('app.user_id',$1,true), set_config('app.espace', 'chercheurs', true)", [id]);
  await p.query('select app.oublier_moi()');
  for (const t of ['avis', 'ponts_gardes', 'mots_cles', 'personnes', 'jetons_agenda', 'envois', 'classements', 'profils']) await p.query(`delete from ${t} where user_id = $1`, [id]);
  // 049 (espaces) : les lignes des autres espaces (Var) aussi, invisibles des règles par ligne de l'espace courant.
  await p.query('select app.supprimer_mes_donnees()');
  await p.query('commit');
  for (const t of ['session', 'account']) await a.query(`delete from "${t}" where "userId" = $1`, [id]);
  await a.query('delete from "user" where id = $1', [id]);
}
console.log(ids.length, 'comptes de test supprimés');
await a.end(); await p.end();
