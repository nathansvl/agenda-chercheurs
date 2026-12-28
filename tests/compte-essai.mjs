// Crée (ou recrée) un compte d'essai avec un profil de juriste en droit public, pour tester le tri et le mail.
// Usage : node --env-file=.env.local tests/compte-essai.mjs essai@exemple.org [--supprimer]
import pg from 'pg';
const email = process.argv[2]; const id = 'essai-' + Buffer.from(email).toString('hex').slice(0, 16);
const url = r => `postgresql://${r}:${encodeURIComponent(process.env[r.toUpperCase() + '_MDP'])}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full`;
const a = new pg.Client({ connectionString: url('role_auth') }); const p = new pg.Client({ connectionString: url('role_app') });
await a.connect(); await p.connect();
// 03/12/2026 : un test qui se connecte avec cette adresse alors que le compte n'existe pas (suite en parallèle) crée un
// compte au nom de l'adresse, avec un autre identifiant : l'insertion plus bas échouait alors (user_email_key) et le test
// suivant tombait sur un compte sans profil, renvoyé à l'accueil. On efface aussi tout compte qui porte l'adresse.
const ids = [...new Set([id, ...(await a.query('select id from "user" where lower(email) = lower($1)', [email])).rows.map(r => r.id)])];
for (const uid of ids) {
  await p.query('begin'); await p.query("select set_config('app.user_id',$1,true), set_config('app.espace', 'chercheurs', true)", [uid]);
  for (const t of ['usage', 'avis', 'gouts', 'ponts_gardes', 'mots_cles', 'personnes', 'jetons_agenda', 'envois', 'classements', 'classements_demandes', 'profils']) await p.query(`delete from ${t} where user_id = $1`, [uid]);
  // 049 (espaces) : les lignes des autres espaces (Var) aussi, invisibles des règles par ligne de l'espace courant.
  await p.query('select app.supprimer_mes_donnees()');
  await p.query('commit');
  await a.query('delete from "user" where id = $1', [uid]);
}
if (!process.argv.includes('--supprimer')) {
  await a.query(`insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") values ($1, '', $2, true, now(), now())`, [id, email]);
  await p.query('begin'); await p.query("select set_config('app.user_id',$1,true), set_config('app.espace', 'chercheurs', true)", [id]);
  await p.query(`insert into profils (user_id, discipline, depart_libelle, depart_lat, depart_lon, transport, temps_max_min, temps_exception_min, curiosite, onboarding_fini, types)
    values ($1, 'droit public', 'Saint-Étienne', 45.43, 4.39, 'train', 120, 300, 1, true, '{colloque,seminaire,appel,soutenance,conference,rencontre,exposition,en_ligne,financement}')`, [id]);
  for (const m of ['droit de l\'environnement', 'démocratie', 'États-Unis', 'Palestine', 'écologie', 'guerre', 'droit public', 'citoyenneté']) await p.query(`insert into mots_cles (user_id, mot, liste) values ($1,$2,'privilegier')`, [id, m]);
  await p.query(`insert into personnes (user_id, nom, sens) values ($1, 'Corine Pelluchon', 'suivre')`, [id]);
  await p.query('commit');
  console.log('compte d\'essai prêt :', email);
} else console.log('compte d\'essai supprimé');
await a.end(); await p.end();
