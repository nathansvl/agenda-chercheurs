// Plafond du classement qui suit les inscrits réels actifs (migration 048, 08/12/2026). Tout se passe dans une transaction
// ANNULÉE à la fin : la migration est rejouée, des inscrits et des dépenses factices sont ajoutés, rien n'est gardé en base.
// Aucun appel d'IA. Usage : node --env-file=.env.local tests/plafond-classement.test.mjs (code de sortie 1 en cas d'échec).
import pg from 'pg';
import fs from 'node:fs';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED });
await c.connect();
const q = async (s, p) => (await c.query(s, p)).rows;
const ok = (cond, msg) => { console.log(`${cond ? 'OK ' : 'ÉCHEC'} ${msg}`); if (!cond) process.exitCode = 1; };
try {
  await c.query('begin');
  await c.query(fs.readFileSync(new URL('../db/migrations/048_plafond_classement_inscrits.sql', import.meta.url), 'utf8'));
  // rejouable
  await c.query(fs.readFileSync(new URL('../db/migrations/048_plafond_classement_inscrits.sql', import.meta.url), 'utf8'));
  ok(true, 'migration appliquée deux fois sans erreur');
  for (const [e, t] of [['a@exemple.org', true], ['x@example.com', true], ['pas6-t3@gmail.com', true], ['reveilqa01@gmail.com', true],
    ['joris.pomeret@univ-st-etienne.fr', false], ['nathan.srvl@gmail.com', false], ['agathefaranda@icloud.com', false]])
    ok((await q('select app.est_compte_test($1) t', [e]))[0].t === t, `est_compte_test(${e}) = ${t}`);
  // Comportement de classement_reserver (paye = true) sur des dépenses factices, avant tout inscrit factice.
  const reserver = async () => {
    await c.query(`select set_config('app.user_id', 'essai048-reserve', true)`);
    await c.query(`delete from app.classements_demandes where user_id = 'essai048-reserve'`);
    return (await q(`select app.classement_reserver('e', true) r`))[0].r;
  };
  const dep = async () => Object.fromEntries(Object.entries((await q(`select coalesce(sum(cout_usd),0) t, coalesce(sum(cout_usd) filter (where poste like 'classement%'),0) cl from app.depenses_ia where le >= date_trunc('month', now())`))[0]).map(([k, v]) => [k, Number(v)]));
  const d0 = await dep();
  console.log(`dépenses du mois : ${d0.t.toFixed(2)} $, classement ${d0.cl.toFixed(2)} $`);
  ok(await reserver() === 'ok', 'réservation acceptée sous les seuils');
  await c.query(`insert into app.depenses_ia (poste, cout_usd) values ('classement-profil', $1)`, [9.5 - d0.cl - 0.01]);
  ok(await reserver() === 'ok', 'acceptée à 9,49 $ de classement (plafond 10 $)');
  await c.query(`insert into app.depenses_ia (poste, cout_usd) values ('classement-profil', 0.02)`);
  ok(await reserver() === 'budget', 'refusée à 9,51 $ de classement (95 % de 10 $)');
  const n0 = (await q('select app.inscrits_reels_actifs() n'))[0].n;
  const p0 = Number((await q('select app.plafond_classement() p'))[0].p);
  console.log(`aujourd'hui : ${n0} inscrits réels actifs, plafond du classement ${p0} $`);
  ok(p0 === Math.min(100, Math.max(10, n0)), 'plafond = min(100, max(10, n))');
  // Inscrits factices : 25 réels actifs, 5 tests, 3 réels sans sujet, 3 réels inactifs (ni mail ni visite depuis 60 j).
  const cree = async (email, { sujet = true, mail = true, vu = null } = {}) => {
    const id = 'essai048-' + email;
    await c.query(`insert into auth."user" (id, name, email, "emailVerified", "createdAt", "updatedAt") values ($1, '', $2, true, now(), now())`, [id, email]);
    await c.query(`insert into app.profils (user_id, onboarding_fini, recevoir_mail, vu_agenda_le) values ($1, true, $2, $3)`, [id, mail, vu]);
    if (sujet) await c.query(`insert into app.mots_cles (user_id, mot, liste) values ($1, 'essai', 'privilegier')`, [id]);
  };
  for (let i = 0; i < 25; i++) await cree(`reel${i}@univ-essai.fr`);
  for (let i = 0; i < 5; i++) await cree(`t${i}@exemple.org`);
  for (let i = 0; i < 3; i++) await cree(`vide${i}@univ-essai.fr`, { sujet: false });
  for (let i = 0; i < 3; i++) await cree(`dort${i}@univ-essai.fr`, { mail: false, vu: new Date(Date.now() - 90 * 86400e3) });
  await cree(`visite@univ-essai.fr`, { mail: false, vu: new Date(Date.now() - 5 * 86400e3) });
  const n1 = (await q('select app.inscrits_reels_actifs() n'))[0].n;
  ok(n1 === n0 + 26, `+25 actifs +1 venu sans mail comptés, tests, sans sujet et inactifs exclus (${n0} -> ${n1})`);
  ok(Number((await q('select app.plafond_classement() p'))[0].p) === Math.min(100, n1), `plafond ${n1} $`);
  ok(await reserver() === 'ok', `même dépense acceptée avec ${n1} inscrits (seuil ${(0.95 * n1).toFixed(2)} $)`);
  const d1 = await dep();
  await c.query(`insert into app.depenses_ia (poste, cout_usd) values ('themes-recherche', $1)`, [99.5 - d1.t + 0.01]);
  ok(await reserver() === 'budget', 'refusée quand le total passe 99,5 $ (garde-fou commun)');
  ok((await q('select app.budget_site_ok() x'))[0].x === true, 'budget_site_ok vrai sous 100 $');
  await c.query(`insert into app.depenses_ia (poste, cout_usd) values ('themes-recherche', 0.6)`);
  ok((await q('select app.budget_site_ok() x'))[0].x === false, 'budget_site_ok faux à 100 $');
  for (let i = 0; i < 120; i++) await cree(`masse${i}@univ-essai.fr`);
  ok(Number((await q('select app.plafond_classement() p'))[0].p) === 100, 'borné à 100 $ au-delà de 100 inscrits');
  // Fonction réécrite : seuils relatifs.
  const def = (await q(`select pg_get_functiondef('app.classement_reserver(text, boolean)'::regprocedure) d`))[0].d;
  ok(def.includes('0.995 * app.plafond_ia_total()') && def.includes('0.95 * app.plafond_classement()'), 'classement_reserver lit les plafonds');
  const def2 = (await q(`select pg_get_functiondef('app.budget_site_ok()'::regprocedure) d`))[0].d;
  ok(def2.includes('< app.plafond_ia_total()'), 'budget_site_ok lit le plafond commun');
  // Droits des rôles de connexion.
  for (const r of ['role_app', 'role_collecte', 'role_envoi', 'role_suivi'])
    ok((await q(`select has_function_privilege($1, 'app.plafond_classement()', 'execute') x`, [r]))[0].x, `${r} peut lire le plafond`);
  ok(!(await q(`select has_function_privilege('public', 'app.inscrits_reels_actifs()', 'execute') x`))[0].x, 'public ne peut pas compter les inscrits');
} finally {
  await c.query('rollback');
  await c.end();
}
