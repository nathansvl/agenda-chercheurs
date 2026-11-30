// Connexion par code à 6 chiffres reçu par mail (025, puis 30/11/2026 : le mail ne contient plus que le code, demande de Nathan).
// Le code ouvre, sur l'appareil où on le tape, le lien de connexion de Better Auth, gardé chiffré et jamais envoyé.
import crypto from 'node:crypto';
import { pool } from './db';

const env = (k: string) => ((import.meta as any).env?.[k] ?? process.env[k]) as string | undefined;
const cle = () => crypto.createHash('sha256').update('code-connexion:' + (env('BETTER_AUTH_SECRET') ?? '')).digest();
const hacher = (x: string) => crypto.createHmac('sha256', cle()).update(x).digest('hex');
export const hachEmail = (email: string) => hacher('email:' + email.trim().toLowerCase());

/** Durée de vie d'un code, et nombre d'échecs qui l'effacent (R01, 30/11/2026). */
export const CODE_MINUTES = 15;
export const CODE_ECHECS_MAX = 5;

// Tests locaux à plusieurs testeurs simultanés : limites élargies, seulement si la variable est posée et le site en http local.
export const limiteLarge = env('AUTH_LIMITE_LOCALE') === 'large' && (env('BETTER_AUTH_URL') ?? '').startsWith('http://localhost');

function chiffrer(texte: string) {
  const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', cle(), iv);
  const corps = Buffer.concat([c.update(texte, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), corps].map(b => b.toString('base64url')).join('.');
}
function dechiffrer(s: string) {
  const [iv, tag, corps] = s.split('.').map(x => Buffer.from(x, 'base64url'));
  const d = crypto.createDecipheriv('aes-256-gcm', cle(), iv); d.setAuthTag(tag);
  return Buffer.concat([d.update(corps), d.final()]).toString('utf8');
}

/** R05 et R07 (30/11/2026) : adresse IP du visiteur. Sur Vercel, le premier élément de x-forwarded-for est posé par Vercel. */
export function ipDe(req: Request, repli?: string) {
  const xff = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = (xff || req.headers.get('x-real-ip')?.trim() || repli || 'inconnue').slice(0, 64);
  // Une IPv6 se compte par bloc /64 : un attaquant en change librement à l'intérieur de son bloc.
  return ip.includes(':') && !ip.includes('.') ? bloc64(ip) : ip;
}

/** U4 (30/11/2026) : les 4 premiers groupes d'une IPv6, l'adresse abrégée (« :: ») étant d'abord développée. */
function bloc64(ip: string) {
  const [g, d = ''] = ip.split('%')[0].toLowerCase().split('::');
  const gauche = g ? g.split(':') : [], droite = d ? d.split(':') : [];
  const plein = ip.includes('::') ? [...gauche, ...Array(Math.max(0, 8 - gauche.length - droite.length)).fill('0'), ...droite] : gauche;
  return plein.slice(0, 4).map(x => (x || '0').replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

// Limites de la connexion (R05, R07, 30/11/2026). Par adresse, par IP (assez large pour un campus derrière une seule IP),
// et un plafond global qui borne le volume de mails et d'essais quoi qu'il arrive. Les clés sont hachées, jamais en clair.
const LIMITES = {
  mail: { adresse: [3, '15 minutes'], ip: [20, '1 hour'], global: [300, '1 hour'] },
  code: { adresse: [10, '15 minutes'], ip: [30, '15 minutes'], global: [600, '1 hour'] },
} as const;

/** Vrai si la demande passe toutes les limites (app.autoriser, atomique depuis 026). */
export async function autoriserConnexion(type: 'mail' | 'code', email: string, ip: string) {
  const l = LIMITES[type], x = limiteLarge ? 100 : 1;
  const essais: [string, number, string][] = [
    [`${type}:ip:` + hacher('ip:' + ip), l.ip[0] * x, l.ip[1]],
    [`${type}:adresse:` + hachEmail(email), l.adresse[0] * x, l.adresse[1]],
    [`${type}:global`, l.global[0] * x, l.global[1]],
  ];
  const db = pool('role_app');
  for (const [k, maxi, fenetre] of essais) {
    if (!(await db.query('select app.autoriser($1, $2, $3::interval) ok', [k, maxi, fenetre])).rows[0].ok) return false;
  }
  return true;
}

/** Crée le code d'une adresse (il remplace le précédent, échecs remis à zéro) et le renvoie pour le mail. */
export async function creerCode(email: string, lien: string) {
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const a = pool('role_auth');
  // R22 : les codes expirés ne restent pas en base.
  await a.query('delete from auth.codes_connexion where expire_le < now()');
  await a.query(
    `insert into auth.codes_connexion (email_hash, code_hash, lien_chiffre, expire_le, echecs) values ($1, $2, $3, now() + make_interval(mins => $4), 0)
     on conflict (email_hash) do update set code_hash = excluded.code_hash, lien_chiffre = excluded.lien_chiffre, expire_le = excluded.expire_le, echecs = 0`,
    [hachEmail(email), hacher('code:' + email.trim().toLowerCase() + ':' + code), chiffrer(lien), CODE_MINUTES]);
  return code;
}

/** Efface le code d'une adresse (suppression du compte, R22). */
export async function effacerCode(email: string) {
  await pool('role_auth').query('delete from auth.codes_connexion where email_hash = $1', [hachEmail(email)]);
}

export type Verification = { lien: string } | { etat: 'faux' | 'perime' };

/**
 * Vérifie le code (R01, 30/11/2026). Tout se joue en une requête sur la ligne verrouillée : le bon code l'efface et rend
 * le lien (une seule fois) ; un mauvais code ajoute un échec, et la ligne est effacée au 5e. Des essais simultanés passent
 * donc l'un après l'autre, et seuls les 5 premiers comptent.
 */
export async function verifierCode(email: string, code: string): Promise<Verification> {
  const e = email.trim().toLowerCase(), c = code.replace(/\D/g, '');
  if (c.length !== 6) return { etat: 'faux' };
  const r = (await pool('role_auth').query(
    `with ligne as (
       select email_hash from auth.codes_connexion
        where email_hash = $1 and expire_le > now() and echecs < $3 for update),
     bon as (
       delete from auth.codes_connexion t using ligne
        where t.email_hash = ligne.email_hash and t.code_hash = $2 returning t.lien_chiffre),
     mauvais as (
       update auth.codes_connexion t set echecs = t.echecs + 1 from ligne
        where t.email_hash = ligne.email_hash and t.code_hash <> $2 returning t.echecs)
     select (select count(*) from ligne)::int trouve, (select lien_chiffre from bon) lien, (select echecs from mauvais) echecs`,
    [hachEmail(e), hacher('code:' + e + ':' + c), CODE_ECHECS_MAX])).rows[0];
  if (!r.trouve) return { etat: 'perime' };
  if (r.lien) { try { return { lien: dechiffrer(r.lien) }; } catch { return { etat: 'perime' }; } }
  if (r.echecs >= CODE_ECHECS_MAX) {
    await pool('role_auth').query('delete from auth.codes_connexion where email_hash = $1 and echecs >= $2', [hachEmail(e), CODE_ECHECS_MAX]);
    return { etat: 'perime' };
  }
  return { etat: 'faux' };
}
