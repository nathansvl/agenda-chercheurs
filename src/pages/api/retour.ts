import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { VERSION } from '../../lib/marque';
import { hacher, ipDe } from '../../lib/code-connexion';

// UA6 (30/11/2026) : écriture possible sans compte, donc limitée par IP (et par compte connecté) et pour tout le site.
async function permis(ctx: Parameters<APIRoute>[0], quoi: string) {
  let ip: string | undefined; try { ip = ctx.clientAddress; } catch {}
  const cles: [string, number, string][] = [
    [`${quoi}:ip:` + hacher('ip:' + ipDe(ctx.request, ip)), 20, '1 hour'],
    ...(ctx.locals.user ? [[`${quoi}:compte:${ctx.locals.user.id}`, 40, '1 day'] as [string, number, string]] : []),
    [`${quoi}:global`, 400, '1 day'],
  ];
  return commeUtilisateur(ctx.locals.user?.id ?? null, async c => {
    for (const [k, m, f] of cles) if (!(await c.query('select app.autoriser($1, $2, $3::interval) ok', [k, m, f])).rows[0].ok) return false;
    return true;
  });
}

// Passe 3 (P3-21) : colonne « prevenir » (migration 035). Tant qu'elle n'existe pas, la question s'enregistre comme avant ;
// on revérifie toutes les 10 minutes, sans requête qui échoue dans la transaction.
let colonnePrevenir: { le: number; ok: boolean } | null = null;
async function avecPrevenir(c: import('pg').PoolClient) {
  if (!colonnePrevenir || (!colonnePrevenir.ok && Date.now() - colonnePrevenir.le > 600_000))
    colonnePrevenir = { le: Date.now(), ok: !!(await c.query(`select 1 from information_schema.columns where table_schema = 'app' and table_name = 'retours' and column_name = 'prevenir'`)).rowCount };
  return colonnePrevenir.ok;
}

// F16 : une question ou une remarque, connectée ou non.
export const POST: APIRoute = async (ctx) => {
  const f = await ctx.request.formData();
  const message = String(f.get('message') ?? '').trim().slice(0, 2000);
  // U3 (30/11/2026) : la page de retour est un chemin du site, jamais une adresse extérieure (//, \\ ou schéma).
  const brut = String(f.get('page') ?? '').slice(0, 200);
  const page = /^\/(?![\/\\])[^\s\\]*$/.test(brut) ? brut : '/';
  if (message.length < 2) return ctx.redirect(page || '/');
  if (!(await permis(ctx, 'retour'))) return new Response(null, { status: 429 });
  const userId = ctx.locals.user?.id ?? null;
  // F05 : une question posée depuis une fiche reste rattachée à son événement (page « /agenda#e-<id> »), relu dans « Mes questions et retours ».
  const evt = String(f.get('evenement') ?? '');
  // Case « Me prévenir par mail » (cochée par défaut) : un formulaire qui l'affiche envoie « prevenir_champ » ; sans elle
  // (formulaires sans la case), une personne connectée est prévenue par défaut. Sans compte, aucune adresse : jamais.
  const prevenir = !!userId && (f.has('prevenir_champ') ? f.get('prevenir') != null : true);
  let prevenirEnregistre = false;
  await commeUtilisateur(userId, async c => {
    let p = page, fonction = String(f.get('fonction') ?? '').slice(0, 60);
    if (userId && /^[A-Za-z0-9_.-]{3,150}$/.test(evt) && (await c.query('select 1 from evenements where id = $1', [evt])).rowCount) { p = '/agenda#e-' + evt; fonction = 'evenement'; }
    if (prevenir && await avecPrevenir(c)) {
      await c.query('insert into retours (user_id, page, fonction, message, version, prevenir) values ($1,$2,$3,$4,$5,true)', [userId, p.slice(0, 200), fonction, message, VERSION]);
      prevenirEnregistre = true;
    } else await c.query('insert into retours (user_id, page, fonction, message, version) values ($1,$2,$3,$4,$5)', [userId, p.slice(0, 200), fonction, message, VERSION]);
  });
  if (ctx.request.headers.get('accept')?.includes('application/json')) return Response.json({ ok: true, prevenir: prevenirEnregistre });
  return ctx.redirect(userId ? (prevenirEnregistre ? '/retours?merci=mail' : '/retours?merci') : (page || '/') + '?merci');
};
