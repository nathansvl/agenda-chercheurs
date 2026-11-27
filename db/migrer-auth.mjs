// Crée ou met à jour les tables de Better Auth dans le schéma auth, avec le rôle role_auth.
import pg from 'pg';
import { betterAuth } from 'better-auth';
import { magicLink } from 'better-auth/plugins';
import { getMigrations } from 'better-auth/db/migration';

const url = `postgresql://role_auth:${encodeURIComponent(process.env.ROLE_AUTH_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full`;
const pool = new pg.Pool({ connectionString: url });
const config = { database: pool, secret: process.env.BETTER_AUTH_SECRET, plugins: [magicLink({ sendMagicLink: async () => {} })] };
const { toBeCreated, toBeAdded, runMigrations } = await getMigrations(config);
console.log('à créer :', toBeCreated.map(t => t.table), 'à compléter :', toBeAdded.map(t => t.table));
await runMigrations();
const r = await pool.query("select table_schema, table_name from information_schema.tables where table_schema in ('auth','public') and table_name in ('user','session','account','verification') order by 1,2");
console.log(r.rows);
await pool.end();
