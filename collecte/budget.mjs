// Plafond de dépense mensuel commun à toutes les tâches qui appellent l'API Anthropic (R03, R11, R23, 30/11/2026).
// Règle de Nathan : 100 $ par mois au total (50 $ jusqu’au 02/12/2026, 60 $ jusqu’au 07/12/2026), dont 30 $ au plus
// pour la recherche par thèmes et, pour le classement par profil (« classement-profil », envoi/classer.ts), 2 $ par inscrit
// réel actif, 10 $ au moins, borné par le plafond commun (08/12/2026 ; 10 $ fixes avant ; 1 $ jusqu’au 28/12/2026, migration 068). Ce plafond du classement n'a
// qu'une source, la fonction app.plafond_classement() de la base (migration 048, règle d'inscrit réel décrite là-bas),
// lue ici (donc par envoi/classer.ts) et par le classement direct du site (app.classement_reserver). Chaque appel est noté dans
// app.depenses_ia ; une tâche regarde ce qui reste avant chaque appel et s'arrête proprement quand il ne reste rien.
//   node collecte/budget.mjs reste <famille>                 affiche le reste ; code de sortie 2 si le plafond est atteint
//   node collecte/budget.mjs noter <poste> <cout.json>       note le total_cost_usd d'une sortie de claude -p
//   node collecte/budget.mjs bilan                           dépense du mois, poste par poste
// Famille « themes » : postes qui commencent par « themes » (plafond des thèmes ET plafond total) ; famille « classement » :
// postes « classement* » (plafond du classement ET plafond total) ; toute autre famille :
// plafond total seul.
// 01/12/2026 (diagnostic de couverture) : la relecture hebdomadaire a mangé 44,71 $ en un passage et bloqué la traduction
// des sujets du site pour le reste du mois. Deux garde-fous :
//  - une RÉSERVE (BUDGET_RESERVE_SITE_USD, 8 $) que seules la traduction des sujets du site (« site-* ») et les ponts
//    (« *-ponts », familles « site » et « ponts ») peuvent entamer : toutes les autres tâches s'arrêtent avant ;
//  - un PLAFOND PAR PASSAGE pour la relecture hebdomadaire (BUDGET_HEBDO_PASSAGE_USD, 10 $) : la famille « hebdo » ne peut
//    pas dépenser plus que ce plafond sur cinq jours glissants (un passage par semaine, qui dure moins d'un jour), ponts exclus.
// 08/12/2026 (049, espaces) : chaque espace a son budget. Les dépenses portent une colonne `espace` ; ici, celles de
// l'espace de la tâche (variable ESPACE, obligatoire depuis le 28/12/2026). Chez les chercheurs, tout ce qui précède est inchangé
// et ne compte que leurs dépenses. Dans un autre espace (« var ») : un seul plafond, celui de app.espaces (10 $ par mois
// pour le Var), toutes familles confondues, et des postes notés « tous-<espace>-<poste> » (049 refuse tout mélange).
import pg from 'pg';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { espaceTache, poserEspace } from './espace-tache.mjs';

export const PLAFOND_TOTAL = Number(process.env.BUDGET_IA_USD ?? 100);
export const PLAFOND_THEMES = Number(process.env.BUDGET_THEMES_USD ?? 30);
export const RESERVE_SITE = Number(process.env.BUDGET_RESERVE_SITE_USD ?? 8);
export const PLAFOND_HEBDO_PASSAGE = Number(process.env.BUDGET_HEBDO_PASSAGE_USD ?? 10);
// Postes protégés par la réserve : traduction des sujets par le site, ponts entre disciplines.
const SITE = `(poste like 'site%' or poste like '%-ponts')`;
// Dépenses autorisées une fois par Nathan au-delà du plafond (10/12/2026 : première passe complète du jugement du Var) :
// notées et visibles au bilan, mais hors du total qui sert aux plafonds.
const HORS = `poste like '%-hors-plafond'`;
// 28/12/2026 (étanchéité stricte) : ESPACE obligatoire et connu (collecte/espace-tache.mjs), plus de repli sur « chercheurs ».
export const ESPACE = espaceTache();
const CHERCHEURS = ESPACE === 'chercheurs';
/** Poste tel qu'il est noté dans l'espace de la tâche. */
export const posteEspace = (poste) => (CHERCHEURS ? poste : `tous-${ESPACE}-${poste}`);

// Prix publics par million de jetons (Console Anthropic, relevés le 30/11/2026 ; Haiku 5.5 le 01/12/2026, jugements de
// pertinence, collecte/juger.ts), pour les appels faits par le SDK, qui ne
// donnent que des jetons. Lecture du cache au dixième du prix d'entrée, écriture du cache à 1,25 fois.
const PRIX = { 'claude-sonnet-5-5': { entree: 2, sortie: 10 }, 'claude-opus-5-5': { entree: 4, sortie: 20 }, 'claude-haiku-5-5': { entree: 0.1, sortie: 0.5 } };

// 28/12/2026 : la connexion pose d'elle-même l'espace de la tâche (app.espace) dès qu'elle est ouverte.
export const connexion = () => {
  const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP ?? '')}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
  const ouvrir = c.connect.bind(c);
  c.connect = async () => { await ouvrir(); await poserEspace(c); };
  return c;
};

/** Coût en dollars d'une réponse de l'API, d'après son champ usage. */
export function coutUsage(usage, modele) {
  const p = PRIX[modele];
  if (!p) throw new Error(`prix inconnu pour ${modele} : à ajouter dans collecte/budget.mjs`);
  if (!usage) return 0;
  const M = 1e6;
  return ((usage.input_tokens ?? 0) * p.entree + (usage.cache_creation_input_tokens ?? 0) * p.entree * 1.25
    + (usage.cache_read_input_tokens ?? 0) * p.entree * 0.1 + (usage.output_tokens ?? 0) * p.sortie) / M;
}

/** Dépense du mois en cours : totale, thèmes, site (réserve) ; et relecture hebdomadaire des cinq derniers jours. */
export async function depenses(c) {
  const r = (await c.query(`select coalesce(sum(cout_usd) filter (where not ${HORS}), 0) total, coalesce(sum(cout_usd) filter (where poste like 'themes%'), 0) themes,
      coalesce(sum(cout_usd) filter (where ${SITE}), 0) site, coalesce(sum(cout_usd) filter (where poste like 'classement%'), 0) classement
    from app.depenses_ia where le >= date_trunc('month', now()) and espace = $1`, [ESPACE])).rows[0];
  const h = (await c.query(`select coalesce(sum(cout_usd), 0) s from app.depenses_ia
    where le >= now() - interval '5 days' and poste like 'hebdo%' and not ${SITE} and espace = $1`, [ESPACE])).rows[0];
  return { total: Number(r.total), themes: Number(r.themes), site: Number(r.site), classement: Number(r.classement), hebdoPassage: Number(h.s) };
}

/** Plafond du mois pour le classement par profil : 2 $ par inscrit réel actif (068, P1 ; 1 $ avant le 28/12/2026), 10 $ au moins, plafond commun au plus (048). */
export async function plafondClassement(c) {
  const r = (await c.query('select app.plafond_classement() p, app.inscrits_reels_actifs() n')).rows[0];
  return { plafond: Number(r.p), inscrits: Number(r.n) };
}

/** Plafond commun des chercheurs pour le mois : BUDGET_IA_USD plus la rallonge du mois (065, app.rallonges_ia). */
export async function plafondTotal(c) {
  return PLAFOND_TOTAL + Number((await c.query('select app.plafond_ia_total() - 100 r')).rows[0].r);
}

/** Plafond mensuel de l'espace de la tâche (049) : 100 $ communs chez les chercheurs (plus la rallonge du mois), app.espaces sinon. */
export async function plafondEspace(c) {
  return CHERCHEURS ? plafondTotal(c) : Number((await c.query('select app.plafond_ia_espace($1) p', [ESPACE])).rows[0].p);
}

/** Ce qui reste à dépenser ce mois pour une famille de postes (jamais négatif). */
export async function reste(c, famille) {
  const d = await depenses(c);
  if (!CHERCHEURS) return Math.max(0, (await plafondEspace(c)) - d.total);
  const total = (await plafondTotal(c)) - d.total;
  if (famille === 'site' || famille === 'ponts') return Math.max(0, total);
  // Les autres tâches laissent intacte la part de la réserve que le site n'a pas encore utilisée.
  let r = total - Math.max(0, RESERVE_SITE - d.site);
  if (famille === 'themes') r = Math.min(r, PLAFOND_THEMES - d.themes);
  if (famille === 'hebdo') r = Math.min(r, PLAFOND_HEBDO_PASSAGE - d.hebdoPassage);
  if (famille === 'classement') r = Math.min(r, (await plafondClassement(c)).plafond - d.classement);
  return Math.max(0, r);
}

/** Note une dépense (rien si nulle ou illisible). */
export async function noter(c, poste, cout) {
  const v = Number(cout);
  if (!Number.isFinite(v) || v <= 0) return 0;
  await c.query('insert into app.depenses_ia (poste, cout_usd, espace) values ($1, $2, $3)', [posteEspace(poste), v, ESPACE]);
  return v;
}

// Utilisation en ligne de commande.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [, , action, a, b] = process.argv;
  // Passage sur le forfait Max de Nathan (travail/scan-max.sh) : claude -p y renvoie un coût théorique qui ne doit ni
  // entamer le plafond de l'API ni arrêter le passage (relecture du 30/11/2026).
  if (process.env.BUDGET_IA === 'off' && (action === 'reste' || action === 'noter')) { console.log('Budget IA ignoré : forfait Max.'); process.exit(0); }
  const c = connexion();
  await c.connect();
  let code = 0;
  try {
    if (action === 'reste' && a) {
      const r = await reste(c, a);
      const d = await depenses(c);
      const pc = await plafondClassement(c);
      if (!CHERCHEURS) console.log(`Budget IA du mois (${a}), espace ${ESPACE} : reste ${r.toFixed(2)} $ ; dépensé ${d.total.toFixed(2)} $ sur ${await plafondEspace(c)} $.`);
      if (CHERCHEURS) console.log(`Budget IA du mois (${a}) : reste ${r.toFixed(2)} $ ; dépensé ${d.total.toFixed(2)} $ sur ${await plafondTotal(c)} $, dont thèmes ${d.themes.toFixed(2)} $ sur ${PLAFOND_THEMES} $, classement ${d.classement.toFixed(2)} $ sur ${pc.plafond} $ (${pc.inscrits} inscrits réels actifs), site et ponts ${d.site.toFixed(2)} $ (réserve ${RESERVE_SITE} $) ; relecture des cinq derniers jours ${d.hebdoPassage.toFixed(2)} $ sur ${PLAFOND_HEBDO_PASSAGE} $ par passage.`);
      if (r <= 0) { console.log('Plafond du mois atteint : rien n’est lancé, la suite attend le mois prochain.'); code = 2; }
    } else if (action === 'noter' && a && b) {
      let v = 0;
      try { v = Number(JSON.parse(fs.readFileSync(b, 'utf8')).total_cost_usd); } catch (e) { console.log(`coût illisible dans ${b} : ${e.message}`); }
      const n = await noter(c, a, v);
      console.log(`cout_usd ${a} ${n}`);
    } else if (action === 'bilan') {
      if (!CHERCHEURS) console.log(`Espace ${ESPACE} : plafond propre de ${await plafondEspace(c)} $ par mois.`);
      for (const r of (await c.query(`select poste, sum(cout_usd) s from app.depenses_ia where le >= date_trunc('month', now()) and espace = $1 group by poste order by 2 desc`, [ESPACE])).rows)
        console.log(`${r.poste} : ${Number(r.s).toFixed(2)} $`);
      const d = await depenses(c);
      const pc = await plafondClassement(c);
      if (!CHERCHEURS) console.log(`Total : ${d.total.toFixed(2)} $ sur ${await plafondEspace(c)} $.`);
      else console.log(`Total : ${d.total.toFixed(2)} $ sur ${await plafondTotal(c)} $ (thèmes ${d.themes.toFixed(2)} $ sur ${PLAFOND_THEMES} $ ; classement ${d.classement.toFixed(2)} $ sur ${pc.plafond} $, ${pc.inscrits} inscrits réels actifs ; site et ponts ${d.site.toFixed(2)} $, réserve ${RESERVE_SITE} $ ; relecture hebdomadaire ${d.hebdoPassage.toFixed(2)} $ sur cinq jours, plafond ${PLAFOND_HEBDO_PASSAGE} $ par passage).`);
    } else { console.error('usage : budget.mjs reste <famille> | noter <poste> <cout.json> | bilan'); code = 1; }
  } finally { await c.end(); }
  process.exit(code);
}

// 22/12/2026 : la limite de dépense réglée dans la console Anthropic (« You have reached your specified workspace API usage
// limits ») est un arrêt prévu, comme le plafond de la base : un avertissement, sortie 0, et plus un mail d'échec par heure.
// Toute autre erreur de l'API reste une panne (sortie 1).
export const limiteConsole = (e) => /usage limits|regain access on/i.test(String(e?.message ?? e ?? ''));
export const avertirLimiteConsole = (e) =>
  console.log(`::warning::Limite de dépense de la console Anthropic atteinte : passage arrêté, rien de compté (${String(e?.message ?? e).slice(0, 200)}).`);
export function tolererLimiteConsole() {
  process.on('uncaughtException', (e) => {
    if (limiteConsole(e)) { avertirLimiteConsole(e); process.exit(0); }
    console.error(e); process.exit(1);
  });
}
