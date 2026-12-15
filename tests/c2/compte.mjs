// Compte d'essai local pour les corrections C2 : creer <n> | supprimer <n>. Session posée en base, cookie pour localhost.
// Lancer depuis le worktree : node --env-file=.env.local <ce fichier> creer 1 <sortie.json>
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
const require = createRequire(process.cwd() + '/package.json');
const pg = require('pg');
const [action, n, sortie] = process.argv.slice(2);
const mail = `c2corr-${n}@exemple.org`;
const id = 'essai-' + crypto.createHash('sha256').update(mail).digest('hex').slice(0, 16) + '-c';
const url = r => `postgresql://${r}:${encodeURIComponent(process.env[r.toUpperCase() + '_MDP'])}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full`;
const a = new pg.Client({ connectionString: url('role_auth') }); const p = new pg.Client({ connectionString: url('role_app') });
await a.connect(); await p.connect();
async function effacer(uid) {
  await p.query('begin'); await p.query("select set_config('app.user_id',$1,true)", [uid]);
  for (const t of ['usage', 'avis', 'gouts', 'ponts_gardes', 'mots_cles', 'personnes', 'jetons_agenda', 'envois', 'classements', 'classements_demandes', 'profils'])
    try { await p.query('savepoint s'); await p.query(`delete from ${t} where user_id = $1`, [uid]); await p.query('release savepoint s'); } catch { await p.query('rollback to savepoint s'); }
  try { await p.query('savepoint s'); await p.query('select app.supprimer_mes_donnees()'); await p.query('release savepoint s'); } catch { await p.query('rollback to savepoint s'); }
  await p.query('commit');
  await a.query('delete from "session" where "userId" = $1', [uid]);
  await a.query('delete from "account" where "userId" = $1', [uid]);
  await a.query('delete from "user" where id = $1', [uid]);
}
for (const { id: x } of (await a.query('select id from "user" where lower(email) = lower($1)', [mail])).rows) await effacer(x);
if (action === 'creer') {
  await a.query(`insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") values ($1, '', $2, true, now(), now())`, [id, mail]);
  const token = crypto.randomBytes(24).toString('base64url'), sid = 'c2corr-' + crypto.randomBytes(6).toString('hex');
  await a.query(`insert into "session" (id, "expiresAt", token, "createdAt", "updatedAt", "ipAddress", "userAgent", "userId") values ($1, now() + interval '6 hours', $2, now(), now(), '', 'c2corr', $3)`, [sid, token, id]);
  const sig = crypto.createHmac('sha256', process.env.BETTER_AUTH_SECRET).update(token).digest('base64');
  fs.writeFileSync(sortie, JSON.stringify({ email: mail, id, valeur: token + '.' + sig }));
  console.log('prêt', mail);
} else console.log('supprimé', mail);
await a.end(); await p.end();
