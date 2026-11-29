// Recherche complémentaire par thème (019) : prépare un lot de termes pour l'IA, tient le budget mensuel, marque le lot fait.
//   node collecte/themes.mjs lister <dossier>     écrit <dossier>/cibles.json (code de sortie 2 : rien à faire ou budget atteint)
//   node collecte/themes.mjs cout <dossier>       journalise le coût (cout.json, cout-verif.json) dans app.depenses_ia
//   node collecte/themes.mjs marquer <dossier>    passe le lot en « fait »
// Aucune donnée personnelle : la file ne contient que des mots et des communes.
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';

const BUDGET_MOIS = Number(process.env.BUDGET_THEMES_USD ?? 30); // choix de Nathan du 29/11/2026
const PAR_LOT = 8;
const [, , action, dossier] = process.argv;
if (!action || !dossier) { console.error('usage : themes.mjs lister|cout|marquer <dossier>'); process.exit(1); }
const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect();
const depense = async () => Number((await c.query(`select coalesce(sum(cout_usd), 0) s from app.depenses_ia where poste like 'themes%' and le >= date_trunc('month', now())`)).rows[0].s);

if (action === 'lister') {
  const deja = await depense();
  if (deja >= BUDGET_MOIS) { console.log(`Budget du mois atteint (${deja.toFixed(2)} $ sur ${BUDGET_MOIS} $) : les thèmes attendent le mois prochain.`); await c.end(); process.exit(2); }
  // Un lot = une même région (la recherche locale a un sens). La demande la plus RÉCENTE passe d'abord : c'est la personne
  // qui vient de s'inscrire et attend son agenda (30/11/2026 : le droit américain d'une vraie inscrite attendait derrière
  // 40 thèmes des personas de test).
  const premier = (await c.query(`select region from app.themes_a_chercher where statut = 'attente' order by demande_le desc limit 1`)).rows[0];
  if (!premier) { console.log('Aucun thème en attente.'); await c.end(); process.exit(2); }
  const lot = (await c.query(`update app.themes_a_chercher set statut = 'en_cours' where cle in (
      select cle from app.themes_a_chercher where statut = 'attente' and region = $1 order by demande_le desc, demandes desc limit $2)
    returning cle, terme, genre`, [premier.region, PAR_LOT])).rows;
  const evts = (await c.query("select id, titre, to_char(date_debut,'YYYY-MM-DD') date from evenements where date_debut >= current_date - 7")).rows;
  const sources_connues = (await c.query('select url from sources where actif')).rows.map(r => r.url);
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const fin = new Date(); fin.setUTCFullYear(fin.getUTCFullYear() + 1);
  fs.mkdirSync(dossier, { recursive: true });
  fs.writeFileSync(path.join(dossier, 'cibles.json'), JSON.stringify({
    aujourdhui, jusqua: fin.toISOString().slice(0, 10), region: premier.region,
    themes: lot.map(x => ({ terme: x.terme, genre: x.genre })), deja: evts, sources_connues,
  }, null, 1));
  fs.writeFileSync(path.join(dossier, 'lot.json'), JSON.stringify(lot.map(x => x.cle)));
  console.log(`Lot : ${lot.length} thèmes autour de « ${premier.region || 'sans région'} » ; dépensé ce mois : ${deja.toFixed(2)} $ sur ${BUDGET_MOIS} $.`);
  console.log(lot.map(x => '  - ' + x.terme + ' (' + x.genre + ')').join('\n'));
} else if (action === 'cout') {
  for (const [f, poste] of [['cout.json', 'themes-recherche'], ['cout-verif.json', 'themes-verification']]) {
    const p = path.join(dossier, f);
    if (!fs.existsSync(p)) continue;
    try {
      const v = Number(JSON.parse(fs.readFileSync(p, 'utf8')).total_cost_usd);
      if (Number.isFinite(v) && v > 0) { await c.query('insert into app.depenses_ia (poste, cout_usd) values ($1, $2)', [poste, v]); console.log(`cout_usd ${poste} ${v}`); }
    } catch (e) { console.log(`coût illisible dans ${f} : ${e.message}`); }
  }
  console.log(`Dépensé ce mois pour les thèmes : ${(await depense()).toFixed(2)} $ sur ${BUDGET_MOIS} $.`);
} else if (action === 'marquer') {
  const p = path.join(dossier, 'lot.json');
  const cles = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : [];
  // Lot fait même si l'IA n'a rien trouvé : on ne repaie pas la même recherche avant 30 jours. Si la recherche n'a pas
  // tourné du tout (pas de cout.json : panne, crédit épuisé), le lot repart en attente.
  const aTourne = fs.existsSync(path.join(dossier, 'cout.json'));
  if (aTourne) await c.query(`update app.themes_a_chercher set statut = 'fait', cherche_le = now() where cle = any($1)`, [cles]);
  else await c.query(`update app.themes_a_chercher set statut = 'attente' where cle = any($1)`, [cles]);
  // Un lot resté « en cours » plus de 6 h (tâche coupée) revient en attente.
  await c.query(`update app.themes_a_chercher set statut = 'attente' where statut = 'en_cours' and demande_le < now() - interval '6 hours' and not (cle = any($1))`, [cles]);
  console.log(`${cles.length} thèmes ${aTourne ? 'marqués faits' : 'remis en attente (la recherche n’a pas tourné)'}.`);
}
await c.end();
