// P7-01 (passe 7 à l'aveugle, 02/12/2026) : classement par profil fait par le site lui-même, dès la fin de l'accueil et
// après chaque changement de profil, au lieu d'attendre la tâche envoi/classer.ts (toutes les 30 min en production,
// environ une minute pendant le test : c'était l'écart principal entre le test et la production).
// Mécanisme (ETAT-DE-L-ART.md, « Classement immédiat ») : waitUntil de @vercel/functions. La page répond tout de suite, la
// fonction reste en vie après la réponse jusqu'à la fin du classement (30 à 40 s mesurés), sous la durée maximale d'une
// fonction sur l'offre Hobby (300 s avec Fluid compute). Écarté : déclencher la tâche GitHub (workflow_dispatch), qui met
// 20 à 60 s à démarrer puis installe les dépendances avant le premier appel.
// Garde-fous (migration 038, fonctions bornées de la base) : une seule demande à la fois par compte, 12 par jour, plafond
// du mois du poste « classement-profil » (app.plafond_classement(), migration 048 : 1 $ par inscrit réel actif, 10 $ au
// moins ; arrêt à 95 %) dans les 100 $ communs (arrêt à 99,5 %) ; comptes d'essai @exemple.org jamais classés sur
// l'API ; CLASSEMENT_DIRECT=off le coupe (la tâche reprend seule). Même présélection, même consigne, même lecture de la
// réponse que la tâche (src/lib/classement.ts). Ce qui part chez Anthropic : le profil sans nom ni adresse, et les fiches
// publiques des candidats.
// En local, sans clé d'API : CLASSEMENT_LOCAL=max fait l'appel sur le forfait Max (collecte/claude-isole.sh), sans coût.
import { waitUntil } from '@vercel/functions';
import Anthropic from '@anthropic-ai/sdk';
import { commeUtilisateur } from './db';
import { lireProfil, lireGouts } from './profil';
import { chargerDonnees, sujetsDuTri, aujourdhui } from './tri';
import { preselectionner, consigneClassement, lireClassement as lireReponse, empreinteProfil, classementAJour, MODELE_CLASSEMENT, SYSTEME_CLASSEMENT } from './classement';

const env = (k: string) => ((import.meta as any).env?.[k] ?? process.env[k]) as string | undefined;
const pause = (ms: number) => new Promise(r => setTimeout(r, ms));
const ESSAI = /@(exemple|example)[.](org|com|fr)$/i;
/** Prix publics d'Opus 5.5 par million de jetons (entrée 4 $, sortie 20 $), comme collecte/budget.mjs. */
const coutOpus = (u: any) => u ? ((u.input_tokens ?? 0) * 4 + (u.cache_creation_input_tokens ?? 0) * 5 + (u.cache_read_input_tokens ?? 0) * 0.4 + (u.output_tokens ?? 0) * 20) / 1e6 : 0;

function mode(email: string): 'api' | 'max' | null {
  if (env('CLASSEMENT') === 'off' || env('CLASSEMENT_DIRECT') === 'off') return null;
  if (env('CLASSEMENT_LOCAL') === 'max') return 'max';
  if (env('ANTHROPIC_API_KEY') && !ESSAI.test(email)) return 'api';
  return null;
}
/** Le site peut-il classer ce compte lui-même ? (sinon la page n'annonce rien : la tâche s'en charge.) */
export const classementDirectPossible = (email: string) => mode(email) !== null;

/** Programme un classement de ce compte, après `delaiMs` (le temps qu'une suite de réglages se termine). Ne bloque jamais
 *  la réponse ; ne lance rien si le classement est à jour ou si une demande est déjà en cours.
 *  E1 (passe C2, 15/12/2026) : `avantFin` permet de partir dès l'écran du trajet enregistré, avant l'écran bonus des
 *  ponts (qui ne change pas l'empreinte du profil) : le classement a de l'avance quand l'agenda s'ouvre. */
export function programmerClassement(user: { id: string; email: string }, delaiMs = 0, opts: { avantFin?: boolean } = {}) {
  if (!mode(user.email)) return;
  const tache = classer(user, delaiMs, 0, !!opts.avantFin).catch(e => console.error('classement direct :', (e as Error).message));
  try { waitUntil(tache); } catch { /* hors Vercel : la tâche suit son cours */ }
}

/** E1 (passe C2) : les durées de la dernière demande de ce processus, pour la mesure (travail local seulement). */
export const mesuresClassement: { lecture_ms: number; appel_ms: number; total_ms: number; candidats: number; jetons_texte: number }[] = [];

async function classer(user: { id: string; email: string }, delaiMs: number, relance: number, avantFin = false): Promise<void> {
  const m = mode(user.email);
  if (!m) return;
  if (delaiMs) await pause(delaiMs);
  const t0 = Date.now();
  // E1 (passe C2, 15/12/2026) : deux transactions au lieu d'une, pour que l'étape « lecture » soit visible de la page
  // pendant la lecture des événements (l'écran d'attente coche ses étapes sur l'état réel de la demande, migration 064).
  const reserve = await commeUtilisateur(user.id, async c => {
    const p = await lireProfil(c, user.id);
    if (!p || !(p.onboarding_fini || (avantFin && p.depart_libelle)) || (!p.mots.length && !p.suivies.length)) return null;
    const actuel = (await c.query('select empreinte, items from app.classements where user_id = $1', [user.id])).rows[0];
    if (actuel && classementAJour(p, actuel.empreinte)) return null;
    const empreinte = empreinteProfil(p);
    const r = (await c.query('select app.classement_reserver($1, $2) r', [empreinte, m === 'api'])).rows[0].r as string;
    if (r !== 'ok') { if (r !== 'deja') console.log(`classement direct ${user.id.slice(0, 6)}… : ${r}`); return null; }
    await c.query("select app.classement_etape('lecture', null)").catch(() => { /* 064 absente : l'écran se contente de l'état */ });
    return { empreinte, precedents: (actuel?.items ?? []) as { id: string; ancien?: boolean; note?: number }[] };
  });
  if (!reserve) return;
  let prepa: { empreinte: string; texte: string; code: Map<string, string>; ids: string[]; precedents: { id: string; ancien?: boolean }[] } | null = null;
  try {
    prepa = await commeUtilisateur(user.id, async c => {
      const p = await lireProfil(c, user.id);
      if (!p) { await c.query('select app.classement_echec(0)'); return null; }
      const d = await chargerDonnees(c, p);
      const { sujets, domaines } = await sujetsDuTri(c, p);
      const cand = preselectionner(d, p, [...sujets, ...domaines]);
      if (cand.length < 5) { await c.query('select app.classement_echec(0)'); return null; }
      const { texte, code, ids } = consigneClassement(p, cand, aujourdhui(), Number.parseInt(user.id.replace(/\W/g, '').slice(-6), 36) || 1, await lireGouts(c, user.id));
      await c.query("select app.classement_etape('classement', $1)", [JSON.stringify({ lus: d.prep.length, candidats: cand.length })]).catch(() => {});
      return { empreinte: reserve.empreinte, texte, code, ids, precedents: reserve.precedents };
    });
  } catch (e) {
    console.error(`classement direct ${user.id.slice(0, 6)}… : préparation en échec (${(e as Error).message})`);
    await commeUtilisateur(user.id, c => c.query('select app.classement_echec(0)')).catch(() => {});
    return;
  }
  if (!prepa) return;
  const t1 = Date.now();
  let items: ReturnType<typeof lireReponse> = [], usd = 0;
  try {
    const sortie = m === 'api' ? await appelApi(prepa.texte) : await appelMax(prepa.texte);
    usd = sortie.usd;
    if (!sortie.refus) items = lireReponse(sortie.texte, prepa.code);
  } catch (e) { console.error(`classement direct ${user.id.slice(0, 6)}… : appel en échec (${(e as Error).message})`); }
  const t2 = Date.now();
  const fin = await commeUtilisateur(user.id, async c => {
    const prev = (await c.query('select prevenir from app.classements_demandes where user_id = $1', [user.id]).catch(() => ({ rows: [] as any[] }))).rows[0]?.prevenir === true;
    if (!items.length) { await c.query('select app.classement_echec($1)', [usd]); return { encore: false, prevenir: false, langue: '' }; }
    // P1 (K16) : un classement noté garde aussi les notes 0 et 1, qui ne sont pas des choix et ne reviennent pas.
    // Les choix du classement précédent qu'Opus n'a pas repris restent visibles dans « À côté » (20 au plus, un seul tour).
    const anciens = prepa!.precedents.filter(x => !x.ancien && (x.note == null || x.note >= 2) && !items.some(y => y.id === x.id)).slice(0, 20)
      .map((x, i) => ({ id: x.id, rang: 100 + i, bande: 'cote' as const, pourquoi: '', ancien: true }));
    await c.query('select app.classement_enregistrer($1, $2, $3, $4, $5)', [prepa!.empreinte, MODELE_CLASSEMENT, JSON.stringify([...items, ...anciens]), JSON.stringify(prepa!.ids), usd]);
    if (prev) await c.query('select app.classement_prevenu()').catch(() => {});
    // Le profil a changé pendant l'appel : on reclasse aussitôt (le classement qu'on vient d'écrire reste affiché, périmé).
    const p = await lireProfil(c, user.id);
    return { encore: !!p && empreinteProfil(p) !== prepa!.empreinte, prevenir: prev, langue: p?.langue ?? 'fr' };
  });
  const t3 = Date.now();
  mesuresClassement.push({ lecture_ms: t1 - t0, appel_ms: t2 - t1, total_ms: t3 - t0, candidats: prepa.ids.length, jetons_texte: Math.round(prepa.texte.length / 4) });
  if (mesuresClassement.length > 50) mesuresClassement.shift();
  console.log(`classement direct ${user.id.slice(0, 6)}… : ${items.length} choix en ${((t3 - t0) / 1000).toFixed(0)} s (lecture ${((t1 - t0) / 1000).toFixed(1)} s, appel ${((t2 - t1) / 1000).toFixed(1)} s ; ${m}, ${usd.toFixed(3)} $)`);
  // E1 : la personne a demandé à être prévenue (attente de plus d'une minute) : un mail court, sans rien d'autre.
  if (fin.prevenir) await prevenirParMail(user, fin.langue).catch(e => console.error('classement direct : mail de fin en échec', (e as Error).message));
  if (fin.encore && relance < 2) await classer(user, 2_000, relance + 1);
}

/** Mail « ta sélection est prête » (E1, passe C2), dans la langue du profil. Rien d'autre que le lien de l'agenda. */
async function prevenirParMail(user: { id: string; email: string }, langue: string) {
  const { envoyer } = await import('./mail');
  const { traduire, LANGUES } = await import('../i18n');
  const l = ((LANGUES as readonly string[]).includes(langue) ? langue : 'fr') as any;
  const t = traduire(l);
  const site = (env('BETTER_AUTH_URL') || 'https://auxaguets.org').replace(/\/$/, '');
  const lien = `${site}/agenda`;
  await envoyer({ a: user.email, objet: t('c2.attente_mail_objet'), texte: t('c2.attente_mail_texte', { lien }) });
}

let client: Anthropic | null = null;
async function appelApi(texte: string) {
  client ??= new Anthropic({ apiKey: env('ANTHROPIC_API_KEY'), timeout: 240_000, maxRetries: 1 });
  // Mêmes réglages que la tâche (envoi/classer.ts) : réflexion adaptative, effort moyen, repli côté serveur.
  const msg = await client.beta.messages.create({ model: MODELE_CLASSEMENT, max_tokens: 16000, thinking: { type: 'adaptive' }, output_config: { effort: 'medium' },
    system: SYSTEME_CLASSEMENT, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', messages: [{ role: 'user', content: texte }] } as any) as any;
  return { texte: (msg.content ?? []).map((b: any) => b.type === 'text' ? b.text : '').join(''), usd: coutOpus(msg.usage), refus: msg.stop_reason === 'refusal' };
}

/** Développement seulement : appel sur le forfait Max (aucune clé, aucun coût), comme travail/passe7/classer-max.ts. */
async function appelMax(texte: string) {
  const { spawn } = await import('node:child_process');
  const path = await import('node:path');
  return await new Promise<{ texte: string; usd: number; refus: boolean }>((ok, ko) => {
    const args = ['-p', '--model', MODELE_CLASSEMENT, '--tools', '', '--setting-sources', '', '--strict-mcp-config', '--system-prompt', SYSTEME_CLASSEMENT, '--exclude-dynamic-system-prompt-sections', '--output-format', 'json'];
    const e = spawn('bash', [path.resolve('collecte/claude-isole.sh'), ...args], { env: { ...process.env, ANTHROPIC_API_KEY: '', BUDGET_IA: 'off' }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    e.stdout.on('data', d => out += d); e.stderr.on('data', d => err += d); e.stdin.end(texte);
    e.on('close', () => { try { const j = JSON.parse(out); if (j.is_error) throw new Error(String(j.result).slice(0, 200)); ok({ texte: String(j.result ?? ''), usd: 0, refus: false }); } catch (x) { ko(new Error('sortie illisible ' + (err || out).slice(0, 300))); } });
  });
}
