// Déclencheur des tâches GitHub par Vercel Cron (01/12/2026). GitHub saute une bonne partie des déclenchements programmés
// (aucune collecte le 01/12, mail de la semaine sauté deux jours, ia-themes toutes les 10 h au lieu de 30 min). Vercel appelle
// cette route en GET avec « Authorization: Bearer <CRON_SECRET> » (vercel.json, crons) ; elle lance la tâche par l'API GitHub
// (workflow_dispatch sur main) avec un jeton limité au dépôt et au droit Actions (GITHUB_ACTIONS_TOKEN). Les créneaux
// « schedule » de GitHub restent en secours : chaque tâche tolère un double déclenchement (concurrency, rattrapage sans
// doublon). Aucune lecture de la base. Voir ETAT-DE-L-ART.md, section « Déclencheur des tâches par Vercel Cron ».
import type { APIRoute } from 'astro';
import { timingSafeEqual, createHash } from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { rechauffer } from '../../../lib/reveil';

export const prerender = false;

const DEPOT = 'nathansvl/agenda-chercheurs';
const TACHES: Record<string, string> = {
  'collecte': 'collecte.yml',
  'mail-semaine': 'mail-semaine.yml',
  'empreintes': 'empreintes.yml',
  'ia-themes': 'ia-themes.yml',
  'instantane': 'instantane.yml',
  'ia-hebdo': 'ia-hebdo.yml',
  'trains': 'trains.yml',
  'rapport-usage': 'rapport-usage.yml',
  // 08/12/2026 (V3) : sorties du Var (espace var), sans IA ni mail.
  'collecte-var': 'collecte-var.yml',
  // 09/12/2026 : mail du jeudi du Var (abonnés sans compte, migration 052), le jeudi matin.
  'mail-var-jeudi': 'mail-var-jeudi.yml',
  // 28/12/2026 : base Neon tenue éveillée le lundi, jour du mail, jusqu'à 20 h (neon-eveil.yml).
  'neon-eveil': 'neon-eveil.yml',
};

const reponse = (corps: string, status: number) =>
  new Response(corps, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

// Comparaison à temps constant, sur des empreintes de même longueur.
const egal = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

export const GET: APIRoute = async ({ params, request }) => {
  const secret = process.env.CRON_SECRET;
  const recu = request.headers.get('authorization') ?? '';
  if (!secret || secret.length < 16 || !egal(recu, `Bearer ${secret}`)) return reponse('refusé', 401);

  const tache = String(params.tache ?? '');
  const fichier = TACHES[tache];
  if (!fichier) return reponse('inconnue', 404);

  // 07/12/2026 : chaque passage d'un cron réveille aussi l'instance (agenda préparé d'avance, voir src/lib/reveil.ts),
  // après la réponse ; sans effet si elle est déjà prête.
  try { waitUntil(rechauffer().then(r => console.log(`[reveil] cron ${tache} : instance ${r.instance} (${r.age_s} s) ${r.pret_avant ? 'déjà prête' : `préparée en ${r.ms} ms`}`))); } catch { /* hors Vercel */ }

  const jeton = process.env.GITHUB_ACTIONS_TOKEN;
  if (!jeton) { console.error(`[cron] ${tache} : jeton GitHub absent`); return reponse('indisponible', 503); }

  const debut = Date.now();
  let statut = 0;
  try {
    const r = await fetch(`https://api.github.com/repos/${DEPOT}/actions/workflows/${fichier}/dispatches`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${jeton}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'aux-aguets-declencheur',
        'Content-Type': 'application/json',
      },
      // ia-hebdo : marqué automatique, pour être sauté si le créneau GitHub du dimanche a déjà fait le passage.
      body: JSON.stringify(tache === 'ia-hebdo' ? { ref: 'main', inputs: { auto: 'true' } } : { ref: 'main' }),
      signal: AbortSignal.timeout(15000),
    });
    statut = r.status;
  } catch (e) {
    console.error(`[cron] ${tache} : appel GitHub impossible (${(e as Error).name})`);
    return reponse('échec', 502);
  }
  const ms = Date.now() - debut;
  // 204 : accepté. Le journal ne contient ni jeton ni secret, seulement la tâche, le code et la durée.
  const planifie = request.headers.get('x-vercel-cron-schedule') ?? 'manuel';
  if (statut === 204) { console.log(`[cron] ${tache} lancée (${planifie}, ${ms} ms)`); return reponse(`${tache} lancée`, 202); }
  console.error(`[cron] ${tache} : GitHub a répondu ${statut} (${planifie}, ${ms} ms)`);
  return reponse('échec', 502);
};
