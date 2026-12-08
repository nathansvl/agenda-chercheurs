// 049 (espaces, 08/12/2026) : les événements, les profils et le mail de la semaine restent chacun dans leur espace
// (chercheurs sur auxaguets.org, Var sur var.auxaguets.org). Données d'essai marquées (identifiants test-espace-*,
// adresses @exemple.org), effacées à la fin même en cas d'échec. Aucun mail ne part (--sans-envoi).
// Usage : node --env-file=.env.local tests/espaces.test.mjs   (code de sortie 1 au moindre écart)
import pg from 'pg';
import { execFileSync } from 'node:child_process';

const hote = process.env.DATABASE_PGHOST_UNPOOLED || process.env.DATABASE_PGHOST;
const base = process.env.DATABASE_PGDATABASE;
const url = (role) => `postgresql://${role}:${encodeURIComponent(process.env[role.toUpperCase() + '_MDP'])}@${hote}/${base}?sslmode=verify-full`;

let echecs = 0;
const ok = (cond, msg) => { console.log((cond ? 'ok    ' : 'ÉCHEC ') + msg); if (!cond) echecs++; };

const app = new pg.Client({ connectionString: url('role_app') });
const collecte = new pg.Client({ connectionString: url('role_collecte') });
const envoi = new pg.Client({ connectionString: url('role_envoi') });
const auth = new pg.Client({ connectionString: url('role_auth') });
await Promise.all([app.connect(), collecte.connect(), envoi.connect(), auth.connect()]);

const t = Date.now();
// 051 (08/12/2026) : un événement du Var porte le préfixe « var- » (contrainte evenements_prefixe_espace).
const EV_VAR = `var-test-espace-${t}`, EV_CH = `test-espace-ch-${t}`;
const MOT = `zorglubinade${t % 100000}`;   // mot que seuls les deux événements d'essai portent
const U_VAR = `test-espace-uv-${t}`, U_CH = `test-espace-uc-${t}`;
const MAIL_VAR = `test-espace-var-${t}@exemple.org`;
const jour = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);

const dans = async (c, espace, userId, fn) => {
  await c.query('begin');
  try {
    await c.query("select set_config('app.espace', $1, true), set_config('app.user_id', $2, true)", [espace, userId ?? '']);
    return await fn();
  } finally { await c.query('rollback'); }
};
const valide = async (c, espace, userId, fn) => {
  await c.query('begin');
  await c.query("select set_config('app.espace', $1, true), set_config('app.user_id', $2, true)", [espace, userId ?? '']);
  await fn(); await c.query('commit');
};

try {
  // ---------- Événements ----------
  const ev = (id, titre, ville, lat, lon) => collecte.query(`insert into evenements (id, titre, type, date_debut, heure_debut, lieu, ville, pays, lat, lon, lien, source, langue, themes, disciplines, etiquettes)
    values ($1, $2, 'conference', $3, '18:00', 'Salle d''essai', $4, 'FR', $5, $6, 'https://exemple.org/' || $1, 'test-espace', 'fr', $7, '{}', $7)`,
    [id, titre, jour, ville, lat, lon, [MOT]]);
  await valide(collecte, 'var', null, () => ev(EV_VAR, `Soirée ${MOT} à Hyères (essai Var)`, 'Hyères', 43.1204, 6.1286));
  await valide(collecte, 'chercheurs', null, () => ev(EV_CH, `Colloque ${MOT} à Toulon (essai chercheurs)`, 'Toulon', 43.1242, 5.928));
  const espaceDe = (await collecte.query('select id, espace from evenements where id = any($1)', [[EV_VAR, EV_CH]]).catch(() => ({ rows: [] }))).rows;
  ok(true, `événements d'essai écrits (${espaceDe.length} visibles sans espace posé, celui des chercheurs seul attendu)`);
  ok(espaceDe.length === 1 && espaceDe[0].id === EV_CH, 'sans espace posé, la collecte ne voit que les chercheurs (comportement d\'avant)');

  for (const [nom, c] of [['application', app], ['collecte', collecte], ['envoi', envoi]]) {
    const vuVar = await dans(c, 'var', null, async () => (await c.query('select id from evenements where id = any($1)', [[EV_VAR, EV_CH]])).rows.map(r => r.id));
    const vuCh = await dans(c, 'chercheurs', null, async () => (await c.query('select id from evenements where id = any($1)', [[EV_VAR, EV_CH]])).rows.map(r => r.id));
    ok(vuVar.length === 1 && vuVar[0] === EV_VAR, `${nom} : dans le Var, seul l'événement du Var est visible`);
    ok(vuCh.length === 1 && vuCh[0] === EV_CH, `${nom} : chez les chercheurs, seul l'événement des chercheurs est visible`);
  }
  const totalVar = await dans(app, 'var', null, async () => (await app.query("select count(*)::int n from evenements where source <> 'test-espace' and id not like 'var-%'")).rows[0].n);
  ok(totalVar === 0, `aucun événement des chercheurs n'apparaît dans le Var (${totalVar})`);

  // La collecte ne peut pas écrire un événement d'un espace dans un autre
  let refuse = false;
  await dans(collecte, 'chercheurs', null, async () => {
    try { await collecte.query('savepoint s'); await collecte.query(`insert into evenements (id, titre, date_debut, lien, espace) values ($1, 'intrus', $2, 'https://exemple.org', 'var')`, [`test-espace-intrus-${t}`, jour]); }
    catch { refuse = true; await collecte.query('rollback to savepoint s'); }
  });
  ok(refuse, 'depuis les chercheurs, la collecte ne peut pas écrire dans le Var');
  // 051 : dans le Var, un identifiant sans le préfixe « var- » est refusé (deux espaces ne se disputent jamais un identifiant).
  let sansPrefixe = false;
  await dans(collecte, 'var', null, async () => {
    try { await collecte.query('savepoint s'); await collecte.query(`insert into evenements (id, titre, date_debut, lien, source) values ($1, 'sans préfixe', $2, 'https://exemple.org', 'test-espace')`, [`test-espace-sansprefixe-${t}`, jour]); }
    catch { sansPrefixe = true; await collecte.query('rollback to savepoint s'); }
  });
  ok(sansPrefixe, 'dans le Var, un identifiant sans le préfixe « var- » est refusé');
  const maj = await dans(collecte, 'chercheurs', null, async () => (await collecte.query(`update evenements set titre = 'modifié' where id = $1`, [EV_VAR])).rowCount);
  ok(maj === 0, 'depuis les chercheurs, la collecte ne peut pas modifier un événement du Var');

  // ---------- Profils ----------
  await auth.query(`insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") values ($1, '', $2, true, now(), now()), ($3, '', $4, true, now(), now())`,
    [U_VAR, MAIL_VAR, U_CH, `test-espace-ch-${t}@exemple.org`]);
  await valide(app, 'var', U_VAR, async () => {
    await app.query(`insert into profils (user_id, discipline, depart_libelle, depart_lat, depart_lon, transport, temps_max_min, temps_exception_min, curiosite, onboarding_fini, recevoir_mail, types)
      values ($1, '', 'Hyères', 43.1204, 6.1286, 'voiture', 60, 120, 0, true, true, '{conference,colloque,seminaire,rencontre}')`, [U_VAR]);
    await app.query(`insert into mots_cles (user_id, mot, liste) values ($1, $2, 'privilegier')`, [U_VAR, MOT]);
  });
  await valide(app, 'chercheurs', U_CH, () => app.query(`insert into profils (user_id, discipline) values ($1, 'essai')`, [U_CH]));

  const pv = await dans(app, 'chercheurs', U_VAR, async () => (await app.query('select (select count(*) from profils)::int p, (select count(*) from mots_cles)::int m')).rows[0]);
  ok(pv.p === 0 && pv.m === 0, 'le profil et les sujets du Var ne sont pas lus depuis les chercheurs');
  const pv2 = await dans(app, 'var', U_VAR, async () => (await app.query('select count(*)::int n from profils')).rows[0].n);
  ok(pv2 === 1, 'le profil du Var est lu dans le Var');
  const pc = await dans(app, 'var', U_CH, async () => (await app.query('select count(*)::int n from profils')).rows[0].n);
  ok(pc === 0, 'le profil des chercheurs n\'est pas lu depuis le Var');
  const env = await dans(envoi, 'chercheurs', null, async () => (await envoi.query('select count(*)::int n from profils where user_id = $1', [U_VAR])).rows[0].n);
  ok(env === 0, 'la tâche du mail des chercheurs ne lit pas les profils du Var');
  const envV = await dans(envoi, 'var', null, async () => (await envoi.query('select count(*)::int n from profils where user_id = any($1)', [[U_VAR, U_CH]])).rows[0].n);
  ok(envV === 1, 'la tâche du mail du Var ne lit que les profils du Var');

  // Après 050 : une même personne peut avoir un profil dans chaque espace.
  const cle = (await app.query(`select pg_get_constraintdef(oid) d from pg_constraint where conrelid = 'app.profils'::regclass and contype = 'p'`)).rows[0]?.d ?? '';
  if (cle.includes('espace')) {
    await valide(app, 'chercheurs', U_VAR, () => app.query(`insert into profils (user_id, discipline) values ($1, 'autre espace')`, [U_VAR]));
    const deux = await dans(app, 'chercheurs', U_VAR, async () => (await app.query('select discipline from profils')).rows);
    ok(deux.length === 1 && deux[0].discipline === 'autre espace', 'une même personne a un profil distinct dans chaque espace');
  } else console.log('(clés par espace pas encore posées, 050 : profil double non testé)');

  // Suppression du compte : tous les espaces
  // (fait en fin de test par app.supprimer_mes_donnees, contrôlé ci-dessous)

  // ---------- Mail de la semaine ----------
  // INSTANTANE=off : les événements d'essai, écrits à l'instant, ne sont dans aucun instantané (celui du Var existe depuis V3).
  const lancer = (espace, adresse) => execFileSync(process.execPath, ['--env-file=.env.local', 'node_modules/tsx/dist/cli.mjs', 'envoi/semaine.ts', '--essai', adresse, '--sans-envoi'],
    { env: { ...process.env, ESPACE: espace, MAIL_MODE: 'fichier', BUDGET_IA: 'off', INSTANTANE: 'off' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const sortieVar = lancer('var', MAIL_VAR);
  ok(sortieVar.includes('essai Var'), "le mail du Var propose l'événement du Var" + (sortieVar.includes('essai Var') ? '' : ` (sortie : ${sortieVar.slice(-600)})`));
  ok(!sortieVar.includes('essai chercheurs'), 'le mail du Var ne propose aucun événement des chercheurs');
  const sortieCh = lancer('chercheurs', MAIL_VAR);
  ok(!sortieCh.includes('essai Var') && !sortieCh.includes(MAIL_VAR), 'le compte du Var ne reçoit rien côté chercheurs (pas de profil chercheurs)');
  let refusReel = false;
  try { execFileSync(process.execPath, ['--env-file=.env.local', 'node_modules/tsx/dist/cli.mjs', 'envoi/semaine.ts'], { env: { ...process.env, ESPACE: 'var', MAIL_MODE: 'fichier' }, stdio: 'ignore' }); }
  catch { refusReel = true; }
  ok(refusReel, 'aucun envoi réel n\'est encore prévu dans le Var (la tâche refuse sans --essai)');
} finally {
  // ---------- Ménage, même en cas d'échec ----------
  for (const u of [U_VAR, U_CH]) {
    await app.query('begin'); await app.query("select set_config('app.user_id', $1, true)", [u]);
    await app.query('select app.supprimer_mes_donnees()'); await app.query('commit');
  }
  const restes = await dans(app, 'var', U_VAR, async () => (await app.query('select count(*)::int n from profils')).rows[0].n);
  ok(restes === 0, 'la suppression du compte efface aussi les données du Var');
  await auth.query('delete from "user" where id = any($1)', [[U_VAR, U_CH]]);
  // Aucun rôle de l'appli n'efface d'événement : le propriétaire de la base retire les deux d'essai (et leurs jugements).
  const proprio = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED }); await proprio.connect();
  await proprio.query("delete from app.evenements where (id like 'test-espace-%' or id like 'var-test-espace-%') and source = 'test-espace'");
  await proprio.end();
  await Promise.all([app.end(), collecte.end(), envoi.end(), auth.end()]);
}
console.log(echecs ? `\n${echecs} échec(s)` : '\nEspaces cloisonnés : événements, profils et mail restent dans leur espace.');
process.exit(echecs ? 1 : 0);
