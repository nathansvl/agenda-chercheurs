// Droits accordés par role_auth, propriétaire des tables de connexion (le propriétaire de la base ne peut pas les donner).
import pg from 'pg';
const c = new pg.Client({ connectionString: `postgresql://role_auth:${encodeURIComponent(process.env.ROLE_AUTH_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect();
await c.query('grant select ("id", "email") on auth."user" to role_envoi');
console.log('role_envoi : lecture de id et email seulement');
// 043 (07/12/2026) : le rapport d'usage et /admin/usage nomment les inscrits (adresse, date d'inscription, dates de session).
await c.query('grant usage on schema auth to role_suivi');
await c.query('grant select ("id", "email", "createdAt") on auth."user" to role_suivi');
await c.query('grant select ("userId", "createdAt", "updatedAt") on auth."session" to role_suivi');
console.log("role_suivi : adresse, date d'inscription et dates de session seulement");
await c.end();
