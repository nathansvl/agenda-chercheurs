// Connexions à la base, une par rôle. Aucune ne contourne les règles par ligne.
import pg from 'pg';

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
const DELAI_CONNEXION = 5_000, DELAI_REQUETE = 15_000;
export const DELAI_BASE = '10s';

const pools: Record<string, pg.Pool> = {};
export function pool(role: 'role_auth' | 'role_app' | 'role_collecte') {
  if (pools[role]) return pools[role];
  const p = new pg.Pool({ connectionString: url(role), max: 3, idleTimeoutMillis: 10_000, connectionTimeoutMillis: DELAI_CONNEXION, query_timeout: DELAI_REQUETE });
  // Neon coupe les connexions inactives (mise en veille, maintenance) : sans écouteur, l'événement 'error' du pool
  // ferait tomber toute l'instance avec les requêtes en cours. Le client fautif est déjà retiré du pool.
  p.on('error', e => console.error(`pool ${role} : connexion inactive perdue :`, e.message));
  return (pools[role] = p);
}

/** Exécute fn dans une transaction où la base sait qui est connecté (règles par ligne). */
export async function commeUtilisateur<T>(userId: string | null, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool('role_app').connect();
  try {
    await c.query('begin');
    // R19 : la base arrête d'elle-même une requête de plus de 10 s (réglage local à la transaction, compatible avec le pooler).
    await c.query("select set_config('app.user_id', $1, true), set_config('statement_timeout', $2, true)", [userId ?? '', DELAI_BASE]);
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
