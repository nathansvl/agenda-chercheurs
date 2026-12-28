// S2 et S4 : une personne ne lit ni n'écrit les données d'une autre ; la collecte ne voit aucune donnée personnelle.
// Usage : node --env-file=.env.local tests/cloisonnement.test.mjs   (code de sortie 1 au moindre écart)
import pg from 'pg';

const hote = process.env.DATABASE_PGHOST_UNPOOLED || process.env.DATABASE_PGHOST;
const base = process.env.DATABASE_PGDATABASE;
const url = (role) => `postgresql://${role}:${encodeURIComponent(process.env[role.toUpperCase() + '_MDP'])}@${hote}/${base}?sslmode=verify-full`;

let echecs = 0;
const ok = (cond, msg) => { console.log((cond ? 'ok    ' : 'ÉCHEC ') + msg); if (!cond) echecs++; };

async function enTantQue(client, userId, fn) {
  await client.query('begin');
  try {
    await client.query("select set_config('app.user_id', $1, true), set_config('app.espace', 'chercheurs', true)", [userId ?? '']);
    return await fn();
  } finally { await client.query('rollback'); }
}

const app = new pg.Client({ connectionString: url('role_app') });
const collecte = new pg.Client({ connectionString: url('role_collecte') });
const auth = new pg.Client({ connectionString: url('role_auth') });
await Promise.all([app.connect(), collecte.connect(), auth.connect()]);

const A = 'test-a-' + Date.now(), B = 'test-b-' + Date.now();

// Attributs des rôles
const attrs = await app.query("select rolname, rolbypassrls, rolsuper from pg_roles where rolname in ('role_app','role_collecte','role_auth')");
ok(attrs.rows.length === 3 && attrs.rows.every(r => !r.rolbypassrls && !r.rolsuper), 'aucun rôle de connexion ne contourne les règles par ligne');

await app.query('begin');
try {
  // A écrit ses données
  await app.query("select set_config('app.user_id', $1, true), set_config('app.espace', 'chercheurs', true)", [A]);
  await app.query("insert into profils (user_id, discipline) values ($1, 'droit public')", [A]);
  await app.query("insert into mots_cles (user_id, mot, liste) values ($1, 'secret de A', 'privilegier')", [A]);
  await app.query("insert into personnes (user_id, nom, sens) values ($1, 'Personne suivie par A', 'suivre')", [A]);

  // B ne voit rien de A
  await app.query("select set_config('app.user_id', $1, true), set_config('app.espace', 'chercheurs', true)", [B]);
  const vus = await app.query("select (select count(*) from profils) p, (select count(*) from mots_cles) m, (select count(*) from personnes) n");
  ok(Object.values(vus.rows[0]).every(v => Number(v) === 0), 'B ne lit aucune ligne de A (profil, mots-clés, personnes)');

  // B ne peut pas écrire au nom de A
  let refuse = false;
  try { await app.query('savepoint s'); await app.query("insert into mots_cles (user_id, mot, liste) values ($1, 'injecté par B', 'privilegier')", [A]); }
  catch { refuse = true; await app.query('rollback to savepoint s'); }
  ok(refuse, 'B ne peut pas écrire une ligne au nom de A');

  const maj = await app.query("update mots_cles set mot = 'modifié par B' where user_id = $1", [A]);
  ok(maj.rowCount === 0, 'B ne peut pas modifier une ligne de A');
  const sup = await app.query("delete from personnes where user_id = $1", [A]);
  ok(sup.rowCount === 0, 'B ne peut pas supprimer une ligne de A');

  // Sans identité : rien
  await app.query("select set_config('app.user_id', '', true), set_config('app.espace', 'chercheurs', true)");
  const anonyme = await app.query('select count(*)::int n from mots_cles');
  ok(anonyme.rows[0].n === 0, 'sans identité, aucune ligne visible');

  // A retrouve bien les siennes
  await app.query("select set_config('app.user_id', $1, true), set_config('app.espace', 'chercheurs', true)", [A]);
  const siens = await app.query('select count(*)::int n from mots_cles');
  ok(siens.rows[0].n === 1, 'A lit sa propre ligne');
} finally { await app.query('rollback'); }

// role_app ne touche pas au schéma auth
let authInterdit = false;
try { await app.query('select count(*) from auth.user'); } catch { authInterdit = true; }
ok(authInterdit, "l'application ne lit pas les tables de connexion");

// role_collecte ne voit aucune donnée personnelle
for (const t of ['profils', 'mots_cles', 'personnes', 'avis', 'retours', 'jetons_agenda', 'envois']) {
  let interdit = false;
  try { await collecte.query(`select 1 from app.${t} limit 1`); } catch { interdit = true; }
  ok(interdit, `la collecte ne lit pas app.${t}`);
}

// role_auth ne voit pas les profils
let authProfil = false;
try { await auth.query('select 1 from app.profils limit 1'); } catch { authProfil = true; }
ok(authProfil, 'le service de connexion ne lit pas les profils');

await Promise.all([app.end(), collecte.end(), auth.end()]);
console.log(echecs ? `\n${echecs} échec(s)` : '\nCloisonnement vérifié : 0 lecture ni écriture croisée.');
process.exit(echecs ? 1 : 0);
