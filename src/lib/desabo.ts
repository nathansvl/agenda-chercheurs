// Désinscription en un clic (07/12/2026) : en-têtes List-Unsubscribe et List-Unsubscribe-Post (RFC 8058), que Gmail et
// Yahoo demandent aux expéditeurs réguliers et qui affichent « Se désabonner » en haut du mail. Le lien porte le compte et
// une signature HMAC (secret DESABO_SECRET, connu du site et de la tâche d'envoi) : sans le secret, personne ne peut
// désinscrire quelqu'un d'autre. Sans secret configuré, pas d'en-tête (le lien « Régler ce mail » du pied reste).
import { createHmac, timingSafeEqual } from 'node:crypto';

const secret = () => process.env.DESABO_SECRET ?? (import.meta as any).env?.DESABO_SECRET as string | undefined;

export function signature(userId: string): string | null {
  const s = secret();
  if (!s || s.length < 16) return null;
  return createHmac('sha256', s).update('desabo:' + userId).digest('base64url').slice(0, 32);
}
export function signatureValide(userId: string, sig: string): boolean {
  const attendu = signature(userId);
  if (!attendu || sig.length !== attendu.length) return false;
  return timingSafeEqual(Buffer.from(attendu), Buffer.from(sig));
}
export function lienDesabo(site: string, userId: string): string | null {
  const sig = signature(userId);
  return sig ? `${site.replace(/\/$/, '')}/api/desabonner?u=${encodeURIComponent(userId)}&j=${sig}` : null;
}
