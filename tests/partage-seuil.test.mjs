// SEC05 (revue du 14/12/2026) : le seuil de 3 comptes des fonctions de partage (expansions_connues, 060 ; sujets_suivis_avec,
// 058) ne se complète plus avec des comptes d'essai ni des comptes neufs. Tout se passe dans une transaction ANNULÉE à la
// fin : 058 et 060 y sont rejouées (deux fois, pour la rejouabilité), des comptes factices ajoutés, rien n'est gardé.
// Aucun appel d'IA. Usage : node --env-file=.env.local tests/partage-seuil.test.mjs (code de sortie 1 en cas d'échec).
import pg from 'pg';
import fs from 'node:fs';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED });
await c.connect();
const q = async (s, p) => (await c.query(s, p)).rows;
const ok = (cond, msg) => { console.log(`${cond ? 'OK ' : 'ÉCHEC'} ${msg}`); if (!cond) process.exitCode = 1; };
const migration = f => fs.readFileSync(new URL('../db/migrations/' + f, import.meta.url), 'utf8');
try {
  await c.query('begin');
  for (let i = 0; i < 2; i++) for (const f of ['058_sujets_suivis_avec.sql', '060_revue_chercheurs.sql']) await c.query(migration(f));
  await c.query(migration('058_sujets_suivis_avec.sql'));   // 058 après 060 : même définition de compte_reel_ancien
  ok(true, '058 et 060 rejouées dans les deux ordres sans erreur');
  const X = 'sujet-essai-sec05-x', Y = 'sujet-essai-sec05-y';
  const cree = async (id, email, joursAge) => {
    await c.query(`insert into auth."user" (id, name, email, "emailVerified", "createdAt", "updatedAt") values ($1, '', $2, true, now() - $3::interval, now())`, [id, email, `${joursAge} days`]);
    await c.query(`insert into app.profils (user_id, onboarding_fini, espace) values ($1, true, 'chercheurs')`, [id]);
    for (const mot of [X, Y]) await c.query(`insert into app.mots_cles (user_id, mot, liste, expansions, partageable, espace) values ($1, $2, 'privilegier', array[$2, $2 || ' bis'], true, 'chercheurs')`, [id, mot]);
  };
  const demander = async (fn) => {
    await c.query(`select set_config('app.user_id', 'sec05-attaquant', true), set_config('app.espace', 'chercheurs', true)`);
    return fn === 'exp' ? (await q('select mot from app.expansions_connues($1)', [[X]])).length
      : (await q('select mot from app.sujets_suivis_avec($1)', [[X]])).filter(r => r.mot === Y).length;
  };
  // Une vraie personne ancienne + deux comptes d'essai : le seuil ne doit PAS être atteint.
  await cree('sec05-vrai1', 'prenom.nom@univ-essai.fr', 90);
  await cree('sec05-essai1', 'a1@exemple.org', 90);
  await cree('sec05-essai2', 'a2@exemple.org', 90);
  ok(await demander('exp') === 0, 'expansions_connues : 1 vrai compte + 2 comptes d\'essai ne suffisent pas');
  ok(await demander('avec') === 0, 'sujets_suivis_avec : idem');
  // Deux comptes à adresse réelle mais créés le jour même : toujours pas.
  await cree('sec05-neuf1', 'neuf1@univ-essai.fr', 0);
  await cree('sec05-neuf2', 'neuf2@univ-essai.fr', 2);
  ok(await demander('exp') === 0, 'comptes réels créés depuis moins de 30 jours non comptés');
  ok(await demander('avec') === 0, 'sujets_suivis_avec : idem');
  // Trois comptes réels anciens : le partage fonctionne.
  await cree('sec05-vrai2', 'deux@univ-essai.fr', 45);
  await cree('sec05-vrai3', 'trois@univ-essai.fr', 31);
  ok(await demander('exp') === 1, 'trois comptes réels anciens : traductions partagées');
  ok(await demander('avec') === 1, 'trois comptes réels anciens : sujet suivi avec proposé');
  // Sujet de départ non partageable chez l'un d'eux : sujets_suivis_avec retombe sous le seuil.
  await c.query(`update app.mots_cles set partageable = false where user_id = 'sec05-vrai3' and mot = $1`, [X]);
  ok(await demander('avec') === 0, 'sujet de départ non partageable : non compté');
} finally {
  await c.query('rollback');
  await c.end();
}
