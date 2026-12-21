// Connexions à la base, une par rôle. Aucune ne contourne les règles par ligne.
import pg from 'pg';
import { espaceCourant } from './espace';
import { chronoCourant, cumuler } from './chrono';

const env = (k: string) => (import.meta.env?.[k] ?? process.env[k]) as string | undefined;

function url(role: string) {
  const hote = env('DATABASE_PGHOST');
  const base = env('DATABASE_PGDATABASE');
  const mdp = env(role.toUpperCase() + '_MDP');
  if (!hote || !base || !mdp) throw new Error(`Connexion ${role} non configurée`);
  return `postgresql://${role}:${encodeURIComponent(mdp)}@${hote}/${base}?sslmode=verify-full`;
}

// R19 (30/11/2026) : délais bornés et écouteur d'erreur.
// connectionTimeoutMillis : une base qui tarde à se réveiller, ou un pool à court de connexions, finit en erreur au bout
// de 5 s (page 500) au lieu de geler l'instance jusqu'au délai maximal de Vercel.
// query_timeout : garde-fou côté Node pour toute requête, y compris celles lancées hors transaction (pool().query).
// Le délai côté base (statement_timeout) est posé dans commeUtilisateur, par transaction : l'hôte passe par le pooler
// de Neon, qui refuse ce réglage en paramètre de connexion.
// 07/12/2026 : DELAI_CONNEXION_MS allonge le délai pour un serveur local sur un réseau lent (tests) ; en ligne, 5 s.
const DELAI_CONNEXION = Number(env('DELAI_CONNEXION_MS')) || 5_000, DELAI_REQUETE = 15_000;
export const DELAI_BASE = '10s';

const pools: Record<string, pg.Pool> = {};
export function pool(role: 'role_auth' | 'role_app' | 'role_collecte' | 'role_suivi') {
  if (pools[role]) return pools[role];
  const p = new pg.Pool({ connectionString: url(role), max: 3, idleTimeoutMillis: 10_000, connectionTimeoutMillis: DELAI_CONNEXION, query_timeout: DELAI_REQUETE });
  // Neon coupe les connexions inactives (mise en veille, maintenance) : sans écouteur, l'événement 'error' du pool
  // ferait tomber toute l'instance avec les requêtes en cours. Le client fautif est déjà retiré du pool.
  p.on('error', e => console.error(`pool ${role} : connexion inactive perdue :`, e.message));
  return (pools[role] = p);
}

/** Passe 3 (P3-04, 01/12/2026) : panne passagère de la base (connexion refusée ou coupée, délai de lecture ou de connexion
 *  dépassé, base en réveil). Mesuré pendant la passe 3 : « Query read timeout » et délais de connexion entre 20 h 05 et
 *  20 h 07, affichés en anglais avec la pile du code, puis lus comme une déconnexion. */
export function estPassagere(e: unknown): boolean {
  const x = e as { code?: string; message?: string } | null;
  if (!x) return false;
  if ((x as { coupure?: boolean }).coupure) return true;
  if (x.code && ['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE', 'ENOTFOUND', 'EAI_AGAIN', '57P01', '57P03', '53300', '08000', '08001', '08003', '08006', '57014'].includes(x.code)) return true;
  return /timeout|timed out|connection (terminated|error)|terminating connection|server closed the connection|too many (clients|connections)|getaddrinfo|socket hang up|fetch failed|Connection terminated/i.test(x.message ?? '');
}
const pause = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Exécute fn dans une transaction où la base sait qui est connecté (règles par ligne). Une panne passagère est retentée
 *  une fois après 400 ms : la transaction a été annulée, la rejouer ne fait rien en double. */
export async function commeUtilisateur<T>(userId: string | null, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  try { return await transaction(userId, fn); }
  catch (e) {
    if (!estPassagere(e)) throw e;
    console.warn('base : panne passagère, nouvel essai :', (e as Error).message);
    await pause(400);
    return await transaction(userId, fn);
  }
}
async function transaction<T>(userId: string | null, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  // 21/12/2026 : dans une requête de l'agenda (src/lib/chrono.ts), attente de connexion (bd_cx), nombre de requêtes (bd_n)
  // et temps passé à les attendre (bd_ms), cumulés dans les repères du journal.
  const chrono = chronoCourant();
  const tc = chrono ? performance.now() : 0;
  const c = await pool('role_app').connect();
  if (chrono) cumuler('bd_cx', performance.now() - tc);
  // 21/12/2026 (le serveur de dev est tombé sur une coupure de Neon en pleine transaction) : l'écouteur 'error' du pool ne
  // couvre que les connexions inactives. Un client sorti du pool qui perd sa connexion émet 'error' sur lui-même ; sans
  // écouteur, le processus entier tombe. La requête en cours échoue alors d'elle-même (panne passagère, retentée une fois
  // par commeUtilisateur), et le client abîmé est détruit au lieu de revenir dans le pool.
  let casse: Error | null = null;
  const surErreur = (e: Error) => { casse = e; console.error('base : connexion perdue pendant une transaction :', e.message); };
  c.on('error', surErreur);
  const query0 = c.query;
  if (chrono) (c as any).query = function (...a: any[]) {
    const t = performance.now();
    const r = (query0 as any).apply(c, a);
    cumuler('bd_n', 1);
    if (r && typeof r.then === 'function') r.then(() => cumuler('bd_ms', performance.now() - t), () => cumuler('bd_ms', performance.now() - t));
    return r;
  };
  try {
    await c.query('begin');
    // R19 : la base arrête d'elle-même une requête de plus de 10 s (réglage local à la transaction, compatible avec le pooler).
    // 049 (espaces) : la base ne montre que les données de l'espace de la requête (nom d'hôte, src/lib/espace.ts).
    await c.query("select set_config('app.user_id', $1, true), set_config('statement_timeout', $2, true), set_config('app.espace', $3, true)", [userId ?? '', DELAI_BASE, espaceCourant()]);
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    if (casse && e && typeof e === 'object') (e as { coupure?: boolean }).coupure = true;
    if (!casse && estPassagere(e)) casse = e as Error;
    if (!casse) await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    if (chrono) (c as any).query = query0;
    c.removeListener('error', surErreur);
    // Un client abîmé (coupure, délai dépassé) est détruit : rendu au pool, il ferait échouer la requête suivante.
    c.release(casse ?? undefined);
  }
}
