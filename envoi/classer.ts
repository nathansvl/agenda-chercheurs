// Classement par profil par Claude Opus 5.5 (A1 posé sur A2, 02/12/2026, choix de Nathan). Tâche automatique, sur l'API,
// avec le rôle role_envoi (qui lit déjà les profils pour le mail de la semaine). Trois temps, à chaque passage :
//  1. relève les lots hebdomadaires terminés (Message Batches, moitié prix) et enregistre leurs classements ;
//  2. classe tout de suite (appel direct) les profils neufs ou modifiés depuis leur dernier classement, en attendant le site
//     montre A2 seul ;
//  3. une fois par semaine, envoie un lot pour tous les profils.
// Budget : poste « classement-profil » de app.depenses_ia, plafond propre (app.plafond_classement() de la base, migration
// 048 : 1 $ par inscrit réel actif et par mois, 10 $ au moins) dans le
// plafond commun (collecte/budget.mjs). Plafond atteint : rien ne part, le site garde A2, la tâche ne sort pas en erreur.
// Ce qui part chez Anthropic : disciplines, sujets, ville de départ et trajet, personnes suivies, langue, et les fiches
// publiques des candidats ; jamais le nom ni l'adresse mail (le compte n'est désigné que par un numéro de demande).
// 28/12/2026 (choix de Nathan) : P1 allumé en lot une semaine sur deux (CLASSEMENT_NOTATION=on dans empreintes.yml) ;
// calendrier dans src/lib/calendrier-classement.ts. L'appel direct (profil neuf ou modifié) garde l'ancien classement.
// Usage : npx tsx envoi/classer.ts [--sans-appel] [--compte <user_id>] [--max-direct N] [--forcer-semaine]
//   --sans-appel : construit les consignes et affiche le coût estimé, sans rien envoyer ni écrire.
//   --compte : seulement ce compte (essai), appel direct même si son classement est à jour.
import pg from 'pg';
import Anthropic from '@anthropic-ai/sdk';
import { lireProfil, lireGouts, type Profil } from '../src/lib/profil';
import { chargerDonnees, sujetsDuTri, aujourdhui } from '../src/lib/tri';
import { preselectionner, consigneClassement, lireClassement, empreinteProfil, classementAJour, MODELE_CLASSEMENT, SYSTEME_CLASSEMENT, notationActive, consignesNotation, lireNotes, classementDesNotes, type ChoixOpus, type NoteOpus } from '../src/lib/classement';
// @ts-ignore : module JavaScript de la collecte
import { reste, noter, coutUsage, tolererLimiteConsole } from '../collecte/budget.mjs';
tolererLimiteConsole();
import { espaceCourant } from '../src/lib/espace';
import { lotDeLaSemaine } from '../src/lib/calendrier-classement';

const arg = (n: string) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const sansAppel = process.argv.includes('--sans-appel');
const compteSeul = arg('--compte');
const MAX_DIRECT = Number(arg('--max-direct') ?? 6);
const POSTE = 'classement-profil';
/** Coût estimé d'un classement, pour ne rien lancer au-delà du reste : à 600 candidats, 98 000 jetons lus et 3 400 écrits
 *  (mesurés le 07/12/2026, travail/rappel/opus-600), soit 0,46 $ en direct et 0,23 $ en lot ; arrondis au-dessus. */
const ESTIME_DIRECT_LISTE = 0.5, ESTIME_LOT_LISTE = 0.25;
/** P1 (K16, éteint ; CLASSEMENT_NOTATION=on) : Opus note toute la présélection en quatre appels. Mesuré le 28/12/2026 sur
 *  un vrai profil à 600 candidats (travail/densite/p1-noter.py, abonnement) : 107 500 jetons lus et 32 300 écrits, soit
 *  1,08 $ en direct et 0,54 $ en lot ; arrondis au-dessus. */
const NOTATION = notationActive();
// P1 ne sert qu'au lot (moitié prix) des semaines prévues : l'appel direct reste l'ancien classement (0,46 $), sauf --compte
// (essai), qui suit la variable.
const NOTATION_DIRECT = NOTATION && !!compteSeul;
const ESTIME_DIRECT = NOTATION_DIRECT ? 1.2 : ESTIME_DIRECT_LISTE, ESTIME_LOT_P1 = 0.6;
const SYSTEME_NOTATION = 'Tu notes des événements scientifiques pour une personne précise. Tu réponds uniquement en JSON valide.';
/** Contenu d'un appel de notation : le début commun (profil et tâche) en cache, puis la partie des candidats. */
const contenuNotation = (prefixe: string, partie: string) => [{ type: 'text' as const, text: prefixe, cache_control: { type: 'ephemeral' as const } }, { type: 'text' as const, text: partie }];
const PARAMS = { model: MODELE_CLASSEMENT, max_tokens: 16000, thinking: { type: 'adaptive' as const }, output_config: { effort: 'medium' as const }, system: SYSTEME_CLASSEMENT };

const c = new pg.Client({ connectionString: process.env.CLASSER_URL || `postgresql://role_envoi:${encodeURIComponent(process.env.ROLE_ENVOI_MDP ?? '')}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect();
// 049 (espaces) : comptes, classements et budget de l'espace de la tâche (ESPACE, « chercheurs » sans elle).
await c.query("select set_config('app.espace', $1, false)", [espaceCourant()]);
await c.query('set search_path to app, public');
if (!(await c.query(`select to_regclass('app.classements') t`)).rows[0].t) { console.log('table app.classements absente (migration 037) : rien à faire'); await c.end(); process.exit(0); }
const api = sansAppel ? null : new Anthropic({ timeout: 300_000, maxRetries: 2 });
const jour = aujourdhui();
const sortie = (m: Anthropic.Messages.Message | Anthropic.Beta.Messages.BetaMessage) => m.content.map(b => b.type === 'text' ? b.text : '').join('');
const cout = (u: any, lot: boolean) => { let v = 0; try { v = coutUsage(u, MODELE_CLASSEMENT); } catch {} return lot ? v / 2 : v; };
async function enregistrer(user: string, empreinte: string, items: ChoixOpus[], vus: string[], usd: number) {
  await c.query(`insert into app.classements (user_id, cree_le, empreinte, modele, items, vus, cout_usd) values ($1, now(), $2, $3, $4, $5, $6)
    on conflict (user_id, espace) do update set cree_le = now(), empreinte = excluded.empreinte, modele = excluded.modele, items = excluded.items, vus = excluded.vus, cout_usd = excluded.cout_usd`,
    [user, empreinte, MODELE_CLASSEMENT, JSON.stringify(items), JSON.stringify(vus), usd]);
}

// ---------- 1. Lots terminés ----------
let releves = 0;
if (api) for (const lot of (await c.query(`select lot_id, demandes, cree_le from app.classements_lots where statut = 'en_cours' order by cree_le`)).rows) {
  const b = await api.messages.batches.retrieve(lot.lot_id);
  if (b.processing_status !== 'ended') { console.log(`lot ${lot.lot_id} : ${b.processing_status}`); continue; }
  let total = 0;
  // P1 : les parties d'une notation (custom_id p3n0, p3n1…) se regroupent par profil avant d'être enregistrées.
  const notations = new Map<string, { notes: NoteOpus[]; faites: number; cout: number }>();
  for await (const r of await api.messages.batches.results(lot.lot_id)) {
    const np = /^(p\d+)n\d+$/.exec(r.custom_id);
    if (np) {
      const dm = lot.demandes[np[1]];
      if (!dm || r.result.type !== 'succeeded') { console.log(`lot ${lot.lot_id} ${r.custom_id} : ${r.result.type}`); continue; }
      const m = r.result.message;
      total += cout(m.usage, true);
      const g = notations.get(np[1]) ?? { notes: [], faites: 0, cout: 0 };
      g.cout += cout(m.usage, true);
      try { if (m.stop_reason !== 'refusal') { g.notes.push(...lireNotes(sortie(m), new Map(dm.codes), g.notes.length)); g.faites++; } } catch {}
      notations.set(np[1], g);
      continue;
    }
    const dm = lot.demandes[r.custom_id];
    if (!dm || r.result.type !== 'succeeded') { console.log(`lot ${lot.lot_id} ${r.custom_id} : ${r.result.type}`); continue; }
    const m = r.result.message;
    total += cout(m.usage, true);
    if (m.stop_reason === 'refusal') { console.log(`${r.custom_id} : refus, A2 gardé`); continue; }
    try {
      // Le profil a changé depuis l'envoi du lot : le classement ne vaut plus, l'appel direct s'en charge.
      const p = await lireProfil(c as any, dm.user);
      if (!p || empreinteProfil(p) !== dm.empreinte) continue;
      const items = lireClassement(sortie(m), new Map(dm.codes));
      if (items.length) { await enregistrer(dm.user, dm.empreinte, items, dm.vus, cout(m.usage, true)); releves++; }
    } catch (e) { console.log(`${r.custom_id} : réponse illisible (${(e as Error).message})`); }
  }
  for (const [cle, g] of notations) {
    const dm = lot.demandes[cle];
    if (g.faites < (dm.parties ?? 0)) { console.log(`${cle} : ${g.faites} parties sur ${dm.parties}, classement gardé`); continue; }
    const p = await lireProfil(c as any, dm.user);
    if (!p || empreinteProfil(p) !== dm.empreinte) continue;
    await enregistrer(dm.user, dm.empreinte, classementDesNotes(g.notes), dm.vus, g.cout); releves++;
  }
  if (total > 0) await noter(c, POSTE, total);
  // Une fois relevé, le lot ne garde plus rien qui désigne un compte.
  await c.query(`update app.classements_lots set statut = 'releve', releve_le = now(), demandes = '{}'::jsonb where lot_id = $1`, [lot.lot_id]);
  console.log(`lot ${lot.lot_id} relevé : ${releves} classements, ${total.toFixed(3)} $`);
}

// ---------- Profils à classer ----------
// Les comptes d'essai des tests et des passes à l'aveugle (adresses @exemple.org, 46 le 02/12/2026 contre 5 vrais comptes)
// ne consomment pas le plafond : ils restent sur A2.
const comptes = (await c.query(`select p.user_id, p.cree_le profil_le, cl.empreinte, cl.cree_le from app.profils p join auth."user" u on u.id = p.user_id
  left join app.classements cl on cl.user_id = p.user_id
  where p.onboarding_fini and u.email !~* '@(exemple|example)[.](org|com|fr)$' ${compteSeul ? 'and p.user_id = $1' : ''} order by p.user_id`, compteSeul ? [compteSeul] : [])).rows;
// P7-01 (02/12/2026, migration 038) : le site classe lui-même un profil neuf ou modifié ; la tâche ne le refait pas tant
// que sa demande est en cours (4 min au plus), elle reste le filet si le site n'a pas pu le faire.
const enCoursSite = new Set<string>((await c.query(`select to_regclass('app.classements_demandes') t`)).rows[0].t
  ? (await c.query(`select user_id from app.classements_demandes where etat = 'en_cours' and demande_le > now() - interval '4 minutes'`)).rows.map(r => r.user_id) : []);
const enLot = new Set<string>((await c.query(`select d.value->>'user' u from app.classements_lots l, jsonb_each(l.demandes) d where l.statut = 'en_cours'`)).rows.map(r => r.u));
type Prepa = { user: string; empreinte: string; texte: string; codes: [string, string][]; vus: string[]; parties?: string[] };
async function preparer(user: string, notation: boolean): Promise<Prepa | null> {
  const p = await lireProfil(c as any, user) as Profil | null;
  if (!p || (!p.mots.length && !p.suivies.length)) return null;
  const d = await chargerDonnees(c as any, p);
  const { sujets, domaines } = await sujetsDuTri(c as any, p);
  const cand = preselectionner(d, p, [...sujets, ...domaines]);
  if (cand.length < 5) return null;   // trop peu pour qu'un classement change quelque chose
  const graine = Number.parseInt(user.replace(/\W/g, '').slice(-6), 36) || 1;
  if (notation) {
    const n = consignesNotation(p, cand, jour, graine, await lireGouts(c as any, user));
    return { user, empreinte: empreinteProfil(p), texte: n.prefixe, codes: [...n.code], vus: n.ids, parties: n.parties };
  }
  const { texte, code, ids } = consigneClassement(p, cand, jour, graine, await lireGouts(c as any, user));
  return { user, empreinte: empreinteProfil(p), texte, codes: [...code], vus: ids };
}

// ---------- 2. Profils neufs ou modifiés : appel direct ----------
let directs = 0, depense = 0;
const faitsDirect = new Set<string>();
const aRefaire: string[] = [];
for (const r of comptes) {
  if (compteSeul) { aRefaire.push(r.user_id); continue; }
  const p = await lireProfil(c as any, r.user_id);
  // Un compte ancien jamais classé (première mise en ligne) attend le lot, moitié prix ; un compte neuf ou un profil modifié
  // passe tout de suite.
  const ancienJamaisClasse = !r.empreinte && Date.now() - new Date(r.profil_le).getTime() > 2 * 86400_000;
  if (p && !classementAJour(p, r.empreinte) && !enLot.has(r.user_id) && !enCoursSite.has(r.user_id) && !ancienJamaisClasse) aRefaire.push(r.user_id);
}
for (const user of aRefaire.slice(0, MAX_DIRECT)) {
  const pr = await preparer(user, NOTATION_DIRECT);
  if (!pr) continue;
  if (sansAppel) { console.log(`[sans appel] ${user.slice(0, 6)}… : ${pr.vus.length} candidats, ${Math.round((pr.texte.length + (pr.parties ?? []).reduce((a, x) => a + x.length + pr.texte.length, 0)) / 3.5)} jetons environ`); continue; }
  if (await reste(c, 'classement') < ESTIME_DIRECT) { console.log('plafond du classement atteint : A2 seul jusqu’au mois prochain'); break; }
  if (pr.parties) {
    // P1 : une note par candidat, partie par partie ; un échec sur une partie laisse le classement précédent.
    try {
      const t0 = Date.now();
      const notes: NoteOpus[] = [];
      let usd = 0;
      for (const partie of pr.parties) {
        const m = await api!.messages.create({ ...PARAMS, system: SYSTEME_NOTATION, messages: [{ role: 'user', content: contenuNotation(pr.texte, partie) }] } as any) as Anthropic.Messages.Message;
        usd += cout(m.usage, false);
        if (m.stop_reason === 'refusal') throw new Error('refus');
        notes.push(...lireNotes(sortie(m), new Map(pr.codes), notes.length));
      }
      depense += usd; await noter(c, POSTE, usd);
      if (notes.length < pr.vus.length / 2) { console.log(`${user.slice(0, 6)}… : ${notes.length} notes sur ${pr.vus.length}, classement gardé`); continue; }
      await enregistrer(user, pr.empreinte, classementDesNotes(notes), pr.vus, usd);
      directs++; faitsDirect.add(user);
      console.log(`${user.slice(0, 6)}… noté en ${((Date.now() - t0) / 1000).toFixed(0)} s : ${notes.filter(x => x.note >= 2).length} choix sur ${notes.length} notes, ${usd.toFixed(3)} $`);
    } catch (e) { console.log(`${user.slice(0, 6)}… : notation en échec (${(e as Error).message}), classement gardé`); }
    continue;
  }
  try {
    const t0 = Date.now();
    // Repli côté serveur si le modèle décline (fallbacks « default ») ; un refus final laisse A2.
    const m = await api!.beta.messages.create({ ...PARAMS, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', messages: [{ role: 'user', content: pr.texte }] } as any) as Anthropic.Beta.Messages.BetaMessage;
    const usd = cout(m.usage, false);
    depense += usd; await noter(c, POSTE, usd);
    if (m.stop_reason === 'refusal') { console.log(`${user.slice(0, 6)}… : refus, A2 gardé`); continue; }
    const items = lireClassement(sortie(m), new Map(pr.codes));
    if (!items.length) { console.log(`${user.slice(0, 6)}… : aucun choix lisible`); continue; }
    await enregistrer(user, pr.empreinte, items, pr.vus, usd);
    directs++; faitsDirect.add(user);
    console.log(`${user.slice(0, 6)}… classé en ${((Date.now() - t0) / 1000).toFixed(0)} s : ${items.length} choix, ${usd.toFixed(3)} $ (entrée ${m.usage.input_tokens}, sortie ${m.usage.output_tokens})`);
  } catch (e) { console.log(`${user.slice(0, 6)}… : appel en échec (${(e as Error).message}), A2 gardé`); }
}

// ---------- 3. Lot de la semaine ----------
const requetesPrevues = (l: Prepa[]) => l.reduce((a, pr) => a + (pr.parties?.length ?? 1), 0);
const dernierLot = (await c.query(`select max(cree_le) d from app.classements_lots`)).rows[0].d;
const calendrier = lotDeLaSemaine(new Date(), dernierLot ? new Date(dernierLot) : null, NOTATION, process.argv.includes('--forcer-semaine'));
const ESTIME_LOT = calendrier.p1 ? ESTIME_LOT_P1 : ESTIME_LOT_LISTE;
console.log(`lot de la semaine : ${calendrier.motif}`);
if (calendrier.du && !compteSeul) {
  const visés = comptes.filter(r => !enLot.has(r.user_id) && !faitsDirect.has(r.user_id) && !(r.cree_le && Date.now() - new Date(r.cree_le).getTime() < 3 * 86400_000)).map(r => r.user_id);
  const prepas: Prepa[] = [];
  for (const u of visés) { const pr = await preparer(u, calendrier.p1); if (pr) prepas.push(pr); }
  const disponible = sansAppel ? Infinity : await reste(c, 'classement');
  const n = Math.min(prepas.length, Math.floor(disponible / ESTIME_LOT));
  if (prepas.length && n === 0) console.log('plafond du classement atteint : pas de lot cette semaine, A2 seul');
  else if (n > 0 && sansAppel) console.log(`[sans appel] lot ${calendrier.p1 ? 'P1 ' : ''}de ${n} profils (${requetesPrevues(prepas.slice(0, n))} requêtes), environ ${(n * ESTIME_LOT).toFixed(2)} $`);
  else if (n > 0) {
    const choisis = prepas.slice(0, n);
    const requetes = choisis.flatMap((pr, i) => pr.parties
      ? pr.parties.map((partie, k) => ({ custom_id: `p${i}n${k}`, params: { ...PARAMS, system: SYSTEME_NOTATION, messages: [{ role: 'user' as const, content: contenuNotation(pr.texte, partie) }] } }))
      : [{ custom_id: `p${i}`, params: { ...PARAMS, messages: [{ role: 'user' as const, content: pr.texte }] } }]);
    const lot = await api!.messages.batches.create({ requests: requetes } as any);
    const demandes = Object.fromEntries(choisis.map((pr, i) => [`p${i}`, { user: pr.user, empreinte: pr.empreinte, codes: pr.codes, vus: pr.vus, ...(pr.parties ? { parties: pr.parties.length } : {}) }]));
    await c.query(`insert into app.classements_lots (lot_id, demandes) values ($1, $2)`, [lot.id, JSON.stringify(demandes)]);
    console.log(`lot ${lot.id} envoyé : ${n} profils`);
  }
}
console.log(`classement : ${releves} relevés, ${directs} directs (${depense.toFixed(3)} $)`);
await c.end();
