// Code à 6 chiffres envoyé avec le lien de connexion (025) : il ouvre le même lien sur l'appareil où on le tape.
import crypto from 'node:crypto';
import { pool } from './db';

const env = (k: string) => ((import.meta as any).env?.[k] ?? process.env[k]) as string | undefined;
const cle = () => crypto.createHash('sha256').update('code-connexion:' + (env('BETTER_AUTH_SECRET') ?? '')).digest();
const hacher = (x: string) => crypto.createHmac('sha256', cle()).update(x).digest('hex');
export const hachEmail = (email: string) => hacher('email:' + email.trim().toLowerCase());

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

/** Crée le code d'une adresse (il remplace le précédent) et le renvoie pour le mail. */
export async function creerCode(email: string, lien: string) {
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  await pool('role_auth').query(
    `insert into auth.codes_connexion (email_hash, code_hash, lien_chiffre, expire_le) values ($1, $2, $3, now() + interval '15 minutes')
     on conflict (email_hash) do update set code_hash = excluded.code_hash, lien_chiffre = excluded.lien_chiffre, expire_le = excluded.expire_le`,
    [hachEmail(email), hacher('code:' + email.trim().toLowerCase() + ':' + code), chiffrer(lien)]);
  return code;
}

/** Vérifie le code : renvoie le lien de connexion (une seule fois) ou null. */
export async function lienDuCode(email: string, code: string) {
  const e = email.trim().toLowerCase(); const c = code.replace(/\D/g, '');
  if (c.length !== 6) return null;
  const r = (await pool('role_auth').query(`select code_hash, lien_chiffre from auth.codes_connexion where email_hash = $1 and expire_le > now()`, [hachEmail(e)])).rows[0];
  if (!r) return null;
  const attendu = Buffer.from(r.code_hash, 'hex'), recu = Buffer.from(hacher('code:' + e + ':' + c), 'hex');
  if (attendu.length !== recu.length || !crypto.timingSafeEqual(attendu, recu)) return null;
  await pool('role_auth').query(`delete from auth.codes_connexion where email_hash = $1`, [hachEmail(e)]);
  try { return dechiffrer(r.lien_chiffre); } catch { return null; }
}
