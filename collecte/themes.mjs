// Recherche complémentaire par thème (019) : prépare un lot de termes pour l'IA, tient le budget mensuel, marque le lot fait.
//   node collecte/themes.mjs lister <dossier>     écrit <dossier>/cibles.json (code de sortie 2 : rien à faire ou budget atteint)
//   node collecte/themes.mjs marquer <dossier>    passe le lot en « fait », ou le remet en attente si la recherche n'a pas tourné
// Les coûts sont notés par collecte/budget.mjs (30/11/2026, R03 et R11 : plafond commun de 60 $ par mois, dont 30 $ pour les
// thèmes, qui compte aussi l'étiquetage, la lecture des accès et la relecture hebdomadaire).
// Aucune donnée personnelle : la file ne contient que des mots et des communes.
import fs from 'node:fs';
import path from 'node:path';
import { connexion, depenses, reste, PLAFOND_THEMES } from './budget.mjs';
import { lireEvenements } from './lire-evenements.mjs';

const PAR_LOT = 8;
const [, , action, dossier] = process.argv;
if (!action || !dossier) { console.error('usage : themes.mjs lister|marquer <dossier>'); process.exit(1); }
const c = connexion();
await c.connect();
const lireJson = (f) => { try { return JSON.parse(fs.readFileSync(path.join(dossier, f), 'utf8')); } catch { return null; } };

if (action === 'lister') {
  const deja = (await depenses(c)).themes;
  if ((await reste(c, 'themes')) <= 0) { console.log(`Budget du mois atteint (thèmes ${deja.toFixed(2)} $ sur ${PLAFOND_THEMES} $, ou plafond total) : les thèmes attendent le mois prochain.`); await c.end(); process.exit(2); }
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
  console.log(`Lot : ${lot.length} thèmes autour de « ${premier.region || 'sans région'} » ; dépensé ce mois pour les thèmes : ${deja.toFixed(2)} $ sur ${PLAFOND_THEMES} $.`);
  console.log(lot.map(x => '  - ' + x.terme + ' (' + x.genre + ')').join('\n'));
} else if (action === 'marquer') {
  const p = path.join(dossier, 'lot.json');
  const cles = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : [];
  // Lot fait même si l'IA n'a rien trouvé : on ne repaie pas la même recherche avant 30 jours. Mais seulement si la recherche
  // a vraiment tourné (30/11/2026, R10) : cout.json existe dès la redirection, même quand claude échoue (crédit épuisé, panne),
  // donc on lit son contenu (JSON lisible, au moins un tour, sans erreur autre que la limite de tours). Et si la recherche a trouvé des événements, leur
  // relecture par Opus doit aussi avoir abouti (verif-ok, écrit par verifier-publier.sh), sinon ils seraient perdus 30 jours.
  const cout = lireJson('cout.json');
  // Un agent arrêté au nombre maximal de tours a bien cherché (ses fichiers sont écrits au fil de l'eau).
  const recherche = !!cout && Number(cout.num_turns) > 0 && (cout.is_error === false || cout.subtype === 'error_max_turns');
  // 30/11/2026 (C2) : un evenements.json au mauvais format n'est plus lu comme « rien trouvé » : le lot repart en file.
  // (C3) : verif-ok n'est écrit que si l'import a publié quelque chose ou qu'il n'y avait rien à publier.
  const lus = lireEvenements(path.join(dossier, 'evenements.json'));
  const trouves = lus.evenements.length;
  const relu = lus.etat !== 'illisible' && (trouves === 0 || fs.existsSync(path.join(dossier, 'verif-ok')));
  const aTourne = recherche && relu;
  if (aTourne) await c.query(`update app.themes_a_chercher set statut = 'fait', cherche_le = now() where cle = any($1)`, [cles]);
  else await c.query(`update app.themes_a_chercher set statut = 'attente' where cle = any($1)`, [cles]);
  // Un lot resté « en cours » plus de 6 h (tâche coupée) revient en attente.
  await c.query(`update app.themes_a_chercher set statut = 'attente' where statut = 'en_cours' and demande_le < now() - interval '6 hours' and not (cle = any($1))`, [cles]);
  const motif = !recherche ? 'la recherche n’a pas tourné' : lus.etat === 'illisible' ? `evenements.json illisible : ${lus.motif}` : 'la relecture n’a pas abouti';
  console.log(`${cles.length} thèmes ${aTourne ? 'marqués faits' : `remis en attente (${motif})`}.`);
}
await c.end();
