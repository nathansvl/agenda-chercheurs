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

const pools: Record<string, pg.Pool> = {};
export function pool(role: 'role_auth' | 'role_app' | 'role_collecte') {
  return (pools[role] ??= new pg.Pool({ connectionString: url(role), max: 3, idleTimeoutMillis: 10_000 }));
}

/** Exécute fn dans une transaction où la base sait qui est connecté (règles par ligne). */
export async function commeUtilisateur<T>(userId: string | null, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool('role_app').connect();
  try {
    await c.query('begin');
    await c.query("select set_config('app.user_id', $1, true)", [userId ?? '']);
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
