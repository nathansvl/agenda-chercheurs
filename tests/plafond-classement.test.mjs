// Plafond du classement qui suit les inscrits réels actifs (migration 048, 08/12/2026 ; fonctions réécrites par 049, espaces ;
// rallonge datée par mois, 065 ; 2 $ par inscrit depuis 068, P1 en lot une semaine sur deux).
// Tout se passe dans une transaction ANNULÉE à la fin : des inscrits et des dépenses factices sont ajoutés, rien n'est gardé.
// 21/12/2026 : le test ne rejoue plus 048. Depuis 049, budget_site_ok lit le plafond de l'espace courant
// (app.plafond_ia_espace(app.espace())) : rejouer 048 levait « seuil 100 introuvable » et le test s'arrêtait avant tout
// contrôle. Il vérifie désormais les fonctions EN BASE, telles que le site les appelle, dans l'espace des chercheurs.
// Aucun appel d'IA. Usage : node --env-file=.env.local tests/plafond-classement.test.mjs (code de sortie 1 en cas d'échec).
import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED });
await c.connect();
const q = async (s, p) => (await c.query(s, p)).rows;
const ok = (cond, msg) => { console.log(`${cond ? 'OK ' : 'ÉCHEC'} ${msg}`); if (!cond) process.exitCode = 1; };
try {
  await c.query('begin');
  await c.query(`select set_config('app.espace', 'chercheurs', true)`);
  for (const f of ['app.est_compte_test(text)', 'app.plafond_ia_total()', 'app.inscrits_reels_actifs()', 'app.plafond_classement()',
    'app.classement_reserver(text, boolean)', 'app.budget_site_ok()', 'app.plafond_ia_espace(text)'])
    ok((await q('select to_regprocedure($1) is not null x', [f]))[0].x, `${f} en base`);
  ok(Number((await q(`select app.plafond_ia_espace('chercheurs') p`))[0].p) === Number((await q('select app.plafond_ia_total() p'))[0].p),
    'plafond de l\'espace chercheurs = plafond commun');
  for (const [e, t] of [['a@exemple.org', true], ['x@example.com', true], ['pas6-t3@gmail.com', true], ['reveilqa01@gmail.com', true],
    ['prenom.nom@univ-st-etienne.fr', false], ['nathan.srvl@gmail.com', false], ['prenom.nom@icloud.com', false]])
    ok((await q('select app.est_compte_test($1) t', [e]))[0].t === t, `est_compte_test(${e}) = ${t}`);
  // Comportement de classement_reserver (paye = true) sur des dépenses factices, avant tout inscrit factice.
  const reserver = async () => {
    await c.query(`select set_config('app.user_id', 'essai048-reserve', true)`);
    await c.query(`delete from app.classements_demandes where user_id = 'essai048-reserve'`);
    return (await q(`select app.classement_reserver('e', true) r`))[0].r;
  };
  const dep = async () => Object.fromEntries(Object.entries((await q(`select coalesce(sum(cout_usd),0) t, coalesce(sum(cout_usd) filter (where poste like 'classement%'),0) cl from app.depenses_ia where le >= date_trunc('month', now()) and espace = 'chercheurs'`))[0]).map(([k, v]) => [k, Number(v)]));
  // 21/12/2026 : les dépenses réelles du mois (99 $ ce jour-là) faisaient refuser pour le garde-fou commun ce qui devait l'être
  // pour le plafond du classement. Dans la transaction annulée, on part d'un mois vide : les seuils se testent seuls.
  const reel = await dep();
  console.log(`dépenses réelles du mois : ${reel.t.toFixed(2)} $, classement ${reel.cl.toFixed(2)} $ (mises de côté le temps du test)`);
  await c.query(`delete from app.depenses_ia where le >= date_trunc('month', now()) and espace = 'chercheurs'`);
  // Rallonge datée du mois (migration 065, +30 $ dont 15 $ de classement en décembre 2026) : mise de côté elle aussi, pour
  // tester les règles de base ; elle est vérifiée à part à la fin.
  const MOIS = `date_trunc('month', now() at time zone 'Europe/Paris')::date`;
  const rallonge = (await q(`select usd, classement_usd from app.rallonges_ia where mois = ${MOIS}`))[0];
  if (rallonge) console.log(`rallonge du mois : ${rallonge.usd} $ dont ${rallonge.classement_usd} $ de classement (mise de côté le temps du test)`);
  await c.query(`delete from app.rallonges_ia where mois = ${MOIS}`);
  const n0 = (await q('select app.inscrits_reels_actifs() n'))[0].n;
  // 068 : 2 $ par inscrit à partir du 1er janvier 2027 (P1 en lot une semaine sur deux), 1 $ avant.
  const F = Date.now() >= Date.parse('2027-01-01T00:00:00+01:00') ? 2 : 1;
  const p0 = Number((await q('select app.plafond_classement() p'))[0].p);
  console.log(`aujourd'hui : ${n0} inscrits réels actifs, plafond du classement ${p0} $`);
  const seuil = 0.95 * p0;
  ok(await reserver() === 'ok', 'réservation acceptée sous les seuils');
  await c.query(`insert into app.depenses_ia (poste, cout_usd) values ('classement-profil', $1)`, [seuil - 0.01]);
  ok(await reserver() === 'ok', `acceptée à ${(seuil - 0.01).toFixed(2)} $ de classement (plafond ${p0} $)`);
  await c.query(`insert into app.depenses_ia (poste, cout_usd) values ('classement-profil', 0.02)`);
  ok(await reserver() === 'budget', `refusée à ${(seuil + 0.01).toFixed(2)} $ de classement (95 % de ${p0} $)`);
  ok(p0 === Math.min(100, Math.max(10, F * n0)), 'plafond = min(100, max(10, F n)) (068)');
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
  ok(Number((await q('select app.plafond_classement() p'))[0].p) === Math.min(100, F * n1), `plafond ${Math.min(100, F * n1)} $`);
  ok(await reserver() === 'ok', `même dépense acceptée avec ${n1} inscrits (seuil ${(0.95 * Math.min(100, F * n1)).toFixed(2)} $)`);
  const d1 = await dep();
  await c.query(`insert into app.depenses_ia (poste, cout_usd) values ('themes-recherche', $1)`, [99.5 - d1.t + 0.01]);
  ok(await reserver() === 'budget', 'refusée quand le total passe 99,5 $ (garde-fou commun)');
  ok((await q('select app.budget_site_ok() x'))[0].x === true, 'budget_site_ok vrai sous 100 $');
  await c.query(`insert into app.depenses_ia (poste, cout_usd) values ('themes-recherche', 0.6)`);
  ok((await q('select app.budget_site_ok() x'))[0].x === false, 'budget_site_ok faux à 100 $');
  for (let i = 0; i < 120; i++) await cree(`masse${i}@univ-essai.fr`);
  ok(Number((await q('select app.plafond_classement() p'))[0].p) === 100, 'borné à 100 $ au-delà de 50 inscrits');
  // Rallonge du mois (065) : elle s'ajoute au plafond commun et au plafond du classement, toujours borné par le commun.
  await c.query(`insert into app.rallonges_ia (mois, usd, classement_usd, motif) values (${MOIS}, 30, 15, 'essai')`);
  ok(Number((await q('select app.plafond_ia_total() p'))[0].p) === 130, 'rallonge de 30 $ : plafond commun 130 $');
  const nR = (await q('select app.inscrits_reels_actifs() n'))[0].n;
  ok(Number((await q('select app.plafond_classement() p'))[0].p) === Math.min(130, Math.max(10, F * nR) + 15), `rallonge de 15 $ de classement : min(130, max(10, ${F} x ${nR}) + 15)`);
  await c.query(`delete from app.rallonges_ia where mois = ${MOIS}`);
  await c.query(`insert into app.rallonges_ia (mois, usd, classement_usd, motif) values ((${MOIS} - interval '1 month')::date, 30, 15, 'essai')`);
  ok(Number((await q('select app.plafond_ia_total() p'))[0].p) === 100, 'rallonge du mois précédent sans effet');
  // Fonction réécrite : seuils relatifs.
  const def = (await q(`select pg_get_functiondef('app.classement_reserver(text, boolean)'::regprocedure) d`))[0].d;
  ok(def.includes('0.995 * app.plafond_ia_total()') && def.includes('0.95 * app.plafond_classement()'), 'classement_reserver lit les plafonds');
  const def2 = (await q(`select pg_get_functiondef('app.budget_site_ok()'::regprocedure) d`))[0].d;
  ok(def2.includes('app.plafond_ia_espace(app.espace())'), 'budget_site_ok lit le plafond de l\'espace courant (049)');
  // Droits des rôles de connexion.
  for (const r of ['role_app', 'role_collecte', 'role_envoi', 'role_suivi'])
    ok((await q(`select has_function_privilege($1, 'app.plafond_classement()', 'execute') x`, [r]))[0].x, `${r} peut lire le plafond`);
  ok(!(await q(`select has_function_privilege('public', 'app.inscrits_reels_actifs()', 'execute') x`))[0].x, 'public ne peut pas compter les inscrits');
} finally {
  await c.query('rollback');
  await c.end();
}
