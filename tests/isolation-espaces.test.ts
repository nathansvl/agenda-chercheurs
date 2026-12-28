// Isolation des espaces (28/12/2026, étanchéité stricte, décision de Nathan ; audit cadrage/audit-organisation-28-12.md,
// F1, F3 et R4). Paramétré sur la liste de src/data/espaces.json : un territoire ajouté (Loire, Saint-Étienne…) est testé
// sans réécrire ce fichier. Prouve, pour chaque espace E et chaque autre espace F :
//  - base, par rôle (role_app, role_collecte, role_envoi) : E ne lit aucune ligne de F, ne peut ni modifier ni effacer une
//    ligne de F, ni en écrire une au nom de F ;
//  - espace absent : la base refuse toute lecture et toute écriture (069, plus de repli sur « chercheurs ») ;
//  - espace inconnu (« loire » tant qu'il n'existe pas) : rien n'est lu, rien ne peut être écrit ;
//  - purge des empreintes (F3) : la tâche de E ne retire aucune empreinte d'un événement de F ;
//  - code : espaceCourant() et collecte/espace-tache.mjs refusent un espace absent ou inconnu, et une vraie tâche
//    (collecte/ids-connus.mjs) s'arrête sans rien lire ;
//  - analyse : chaque script de collecte/ et envoi/ qui ouvre une connexion à role_collecte ou role_envoi pose son espace.
// Aucune écriture sur la base : tout se passe dans des transactions ANNULÉES (rollback), et les essais d'écriture visent
// une seule ligne nommée. Usage : node --env-file=.env.local node_modules/tsx/dist/cli.mjs tests/isolation-espaces.test.ts
import pg from 'pg';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ESPACES, espaceCourant, dansEspace } from '../src/lib/espace';
import { espaceTache, ESPACES_CONNUS } from '../collecte/espace-tache.mjs';

let echecs = 0;
const ok = (cond: unknown, msg: string) => { console.log((cond ? 'ok    ' : 'ÉCHEC ') + msg); if (!cond) echecs++; };
const leve = (fn: () => unknown, motif: RegExp) => { try { fn(); return false; } catch (e) { return motif.test((e as Error).message); } };
const INCONNU = 'loire';

// ---------- Code ----------
ok(ESPACES.length >= 2 && ESPACES.join() === ESPACES_CONNUS.join(), `espaces déclarés, mêmes listes côté site et tâches : ${ESPACES.join(', ')}`);
ok(!ESPACES.includes(INCONNU as never), `« ${INCONNU} » n'est pas encore un espace`);
{
  const avant = process.env.ESPACE;
  delete process.env.ESPACE;
  ok(leve(() => espaceCourant(), /ESPACE absent/), 'espaceCourant() sans requête ni ESPACE : erreur, plus de repli sur « chercheurs »');
  ok(leve(() => espaceTache(), /ESPACE absent/), 'espaceTache() sans ESPACE : erreur');
  process.env.ESPACE = INCONNU;
  ok(leve(() => espaceCourant(), /inconnu/), `espaceCourant() avec ESPACE=${INCONNU} : erreur`);
  ok(leve(() => espaceTache(), /inconnu/), `espaceTache() avec ESPACE=${INCONNU} : erreur`);
  for (const e of ESPACES) {
    process.env.ESPACE = e;
    ok(espaceCourant() === e && espaceTache() === e, `ESPACE=${e} : reconnu`);
    const autre = ESPACES.find(x => x !== e)!;
    ok(dansEspace(autre, () => espaceCourant()) === autre, `dans une requête de ${autre}, l'espace de la requête l'emporte sur ESPACE=${e}`);
  }
  if (avant === undefined) delete process.env.ESPACE; else process.env.ESPACE = avant;
}
{
  // Une vraie tâche : sans ESPACE (ou avec un espace inconnu), elle s'arrête avant toute lecture et n'écrit pas son fichier.
  const sortie = path.join(os.tmpdir(), `isolation-ids-${process.pid}.txt`);
  for (const [nom, val] of [['absent', undefined], ['inconnu', INCONNU]] as const) {
    const env = { ...process.env }; if (val === undefined) delete env.ESPACE; else env.ESPACE = val;
    const r = spawnSync(process.execPath, ['collecte/ids-connus.mjs', sortie], { env, encoding: 'utf8', timeout: 60_000 });
    ok(r.status !== 0 && /ESPACE (absent|« loire » inconnu)/.test(r.stderr) && !fs.existsSync(sortie), `tâche de collecte, ESPACE ${nom} : arrêt avec un message clair, aucun fichier écrit`);
  }
}
{
  // Analyse : toute connexion à role_collecte ou role_envoi dans collecte/ et envoi/ pose son espace.
  const fichiers = ['collecte', 'envoi', 'collecte/empreintes'].flatMap(d => fs.readdirSync(d).filter(f => /\.(mjs|ts)$/.test(f)).map(f => `${d}/${f}`));
  const oublis = fichiers.filter(f => {
    const s = fs.readFileSync(f, 'utf8');
    if (!/postgresql:\/\/role_(collecte|envoi):/.test(s)) return false;
    return !/poserEspace\(|set_config\('app\.espace'/.test(s);
  });
  ok(oublis.length === 0, `scripts qui ouvrent role_collecte ou role_envoi sans poser leur espace : ${oublis.join(', ') || 'aucun'}`);
}

// ---------- Base ----------
const hote = process.env.DATABASE_PGHOST_UNPOOLED || process.env.DATABASE_PGHOST;
const url = (role: string) => `postgresql://${role}:${encodeURIComponent(process.env[role.toUpperCase() + '_MDP'] ?? '')}@${hote}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full`;
const roles = ['role_app', 'role_collecte', 'role_envoi'] as const;
const cx: Record<string, pg.Client> = {};
for (const r of [...roles, 'role_suivi']) { cx[r] = new pg.Client({ connectionString: url(r) }); await cx[r].connect(); }

/** fn dans une transaction toujours annulée, avec l'espace posé (null : réglage vide, comme un oubli). */
const annule = async <T>(c: pg.Client, espace: string | null, fn: () => Promise<T>): Promise<T> => {
  await c.query('begin');
  try {
    await c.query("select set_config('app.espace', $1, true), set_config('app.user_id', '', true)", [espace ?? '']);
    return await fn();
  } finally { await c.query('rollback'); }
};
/** Erreur attendue dans un point de reprise (la transaction continue après). */
const refuse = async (c: pg.Client, sql: string, p: unknown[] = []): Promise<string> => {
  await c.query('savepoint s');
  try { await c.query(sql, p); await c.query('release savepoint s'); return ''; }
  catch (e) { await c.query('rollback to savepoint s'); return (e as Error).message; }
};

// Un événement témoin par espace, choisi par role_suivi (lecture seule, voit tous les espaces).
const temoin: Record<string, string> = {};
for (const e of ESPACES) {
  const r = await cx.role_suivi.query('select id from app.evenements where espace = $1 order by id limit 1', [e]);
  if (r.rows[0]) temoin[e] = r.rows[0].id;
}
ok(ESPACES.filter(e => temoin[e]).length >= 2, `au moins deux espaces ont des événements : ${Object.keys(temoin).join(', ')}`);

// Tables à colonne espace lisibles par chaque rôle (les règles par ligne de 049).
const LIRE: Record<string, string[]> = {
  role_app: ['evenements', 'sources_publiques'],
  role_collecte: ['evenements', 'sources'],
  role_envoi: ['evenements', 'profils', 'mots_cles', 'personnes', 'envois', 'classements'],
};
for (const role of roles) {
  const c = cx[role];
  for (const e of ESPACES) {
    await annule(c, e, async () => {
      for (const t of LIRE[role]) {
        if (t === 'sources_publiques') { ok(!(await refuse(c, 'select 1 from app.sources_publiques limit 1')), `${role}, ${e} : la vue des sources se lit`); continue; }
        const vus = (await c.query(`select distinct espace from app.${t}`)).rows.map(r => r.espace);
        ok(vus.every(x => x === e), `${role}, ${e} : ${t} ne montre que ${e} (${vus.join(', ') || 'vide'})`);
      }
      for (const f of ESPACES.filter(x => x !== e && temoin[x])) {
        const id = temoin[f];
        ok((await c.query('select count(*)::int n from app.evenements where id = $1', [id])).rows[0].n === 0, `${role}, ${e} : l'événement témoin de ${f} est invisible`);
        if (role === 'role_collecte') {
          // Une seule ligne nommée, dans un point de reprise annulé : 0 ligne touchée (règle par ligne) ou droit refusé.
          const essai = async (sql: string) => {
            await c.query('savepoint s');
            try { const r = await c.query(sql, [id]); return r.rowCount === 0 ? '0 ligne' : `${r.rowCount} ligne(s)`; }
            catch (x) { return /permission denied/.test((x as Error).message) ? 'droit refusé' : (x as Error).message; }
            finally { await c.query('rollback to savepoint s'); }
          };
          const maj = await essai(`update app.evenements set masque = masque where id = $1`);
          const eff = await essai(`delete from app.evenements where id = $1`);
          ok(['0 ligne', 'droit refusé'].includes(maj) && ['0 ligne', 'droit refusé'].includes(eff), `role_collecte, ${e} : ne modifie ni n'efface l'événement de ${f} (modifier : ${maj} ; effacer : ${eff})`);
          const m = await refuse(c, `insert into app.evenements (id, titre, lien, date_debut, espace) values ($1, 'essai isolation', '', current_date, $2)`, [`${f}-essai-isolation-${Date.now()}`, f]);
          ok(/row-level security/i.test(m), `role_collecte, ${e} : n'écrit pas une ligne au nom de ${f}`);
        }
      }
      if (role === 'role_collecte') {
        // F3 : la purge des empreintes de E ne retire aucune empreinte d'un événement d'un autre espace.
        const autres = `select count(*)::int n from app.empreintes m where m.genre = 'evenement' and m.cle = any($1)`;
        const ids = (await cx.role_suivi.query(`select id from app.evenements where espace <> $1`, [e])).rows.map(r => r.id);
        const avant = (await c.query(autres, [ids])).rows[0].n;
        await c.query('savepoint s');
        const purge = await refuse(c, 'select app.purger_empreintes_evenements()');
        const apres = (await c.query(autres, [ids])).rows[0].n;
        await c.query('rollback to savepoint s');
        ok(!purge && apres === avant, `role_collecte, ${e} : la purge des empreintes garde les ${avant} empreintes des autres espaces (${purge || 'purge passée'})`);
      }
    });
  }
  // Espace absent : la base refuse (069).
  await annule(c, null, async () => {
    const m = await refuse(c, 'select count(*) from app.evenements');
    ok(/app\.espace absent/.test(m), `${role}, espace absent : lecture des événements refusée (${m.slice(0, 50)})`);
  });
  // Espace inconnu : rien à lire.
  await annule(c, INCONNU, async () => {
    const n = (await c.query('select count(*)::int n from app.evenements')).rows[0].n;
    ok(n === 0, `${role}, espace ${INCONNU} : aucun événement lu`);
  });
}
// Écritures sans espace ou dans un espace inconnu (défaut de colonne app.espace()).
await annule(cx.role_collecte, null, async () => {
  const m = await refuse(cx.role_collecte, `insert into app.evenements (id, titre, lien, date_debut) values ('essai-isolation-sans', 'x', '', current_date)`);
  ok(/app\.espace absent/.test(m), `role_collecte, espace absent : écriture refusée (${m.slice(0, 50)})`);
});
await annule(cx.role_collecte, INCONNU, async () => {
  const m = await refuse(cx.role_collecte, `insert into app.evenements (id, titre, lien, date_debut) values ($1, 'x', '', current_date)`, [`${INCONNU}-essai-isolation`]);
  ok(/foreign key|clé étrangère/i.test(m), `role_collecte, espace ${INCONNU} : écriture refusée (${m.slice(0, 60)})`);
});
await annule(cx.role_envoi, null, async () => {
  const m = await refuse(cx.role_envoi, 'select count(*) from app.profils');
  ok(/app\.espace absent/.test(m), 'role_envoi, espace absent : lecture des profils refusée');
});
// role_suivi lit tous les espaces par construction (rapport du matin) : il ne doit pouvoir écrire aucun événement.
await annule(cx.role_suivi, ESPACES[0], async () => {
  const m = await refuse(cx.role_suivi, `update app.evenements set titre = titre where id = $1`, [temoin[ESPACES[0]]]);
  ok(/permission denied/.test(m), 'role_suivi : aucune écriture sur les événements');
});

for (const c of Object.values(cx)) await c.end();
console.log(echecs ? `\n${echecs} échec(s)` : '\nisolation des espaces : tout est bon');
process.exit(echecs ? 1 : 0);
