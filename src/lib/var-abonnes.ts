// Abonnés du mail du jeudi du Var (09/12/2026, migration 052 ; choix dans ETAT-DE-L-ART.md, « Mail du jeudi du Var »).
// Aucun compte : une adresse, le profil du cookie aa_var, et des liens signés. La signature (HMAC, secret DESABO_SECRET
// déjà connu du site et des tâches) porte un préfixe propre à chaque usage et à l'espace : une signature de désinscription
// des chercheurs (« desabo: ») ne sert jamais ici, et un lien de confirmation ne sert pas à gérer l'abonnement.
// Le site ne lit et n'écrit la table que par les fonctions app.abonne_* (une ligne à la fois, par son identifiant).
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { ProfilVar } from './var-profil';
import { nettoyer, resume } from './var-profil';

const secret = () => process.env.DESABO_SECRET ?? (import.meta as any).env?.DESABO_SECRET as string | undefined;
export type But = 'confirmer' | 'gerer';
export const COOKIE_ABO = 'aa_var_abo';
export const NOM_EXPEDITEUR = 'Aux aguets Var';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Adresse propre (minuscules, sans espaces), ou null si elle n'en a pas la forme. */
export function adressePropre(x: unknown): string | null {
  const s = String(x ?? '').trim().toLowerCase();
  if (s.length < 6 || s.length > 254 || /[\s<>"',;()]/.test(s)) return null;
  return /^[^@]+@[^@]+\.[a-z]{2,}$/.test(s) ? s : null;
}

export function signer(id: string, but: But, espace = 'var'): string | null {
  const s = secret();
  if (!s || s.length < 16 || !UUID.test(id)) return null;
  return createHmac('sha256', s).update(`abo-${espace}-${but}:${id}`).digest('base64url').slice(0, 32);
}
export function signatureValide(id: string, but: But, sig: string, espace = 'var'): boolean {
  const attendu = signer(id, but, espace);
  if (!attendu || typeof sig !== 'string' || sig.length !== attendu.length) return false;
  return timingSafeEqual(Buffer.from(attendu), Buffer.from(sig));
}
const lien = (site: string, chemin: string, id: string, but: But) => {
  const sig = signer(id, but);
  return sig ? `${site.replace(/\/$/, '')}${chemin}?a=${id}&j=${sig}` : null;
};
export const lienConfirmer = (site: string, id: string) => lien(site, '/abonnement/confirmer', id, 'confirmer');
export const lienGerer = (site: string, id: string) => lien(site, '/abonnement/gerer', id, 'gerer');

/** Lit a et j d'une adresse ; null si la signature ne va pas. */
export function lireLien(u: URL, but: But): string | null {
  const id = (u.searchParams.get('a') ?? '').slice(0, 40).toLowerCase();
  const sig = (u.searchParams.get('j') ?? '').slice(0, 64);
  return UUID.test(id) && signatureValide(id, but, sig) ? id : null;
}
/** Cookie posé dans le navigateur qui a confirmé : ses réglages suivront dans le mail. */
export const valeurCookie = (id: string) => { const s = signer(id, 'gerer'); return s ? `${id}.${s}` : null; };
export function lireCookie(v: string | undefined): string | null {
  const [id, sig] = String(v ?? '').split('.');
  return id && sig && UUID.test(id) && signatureValide(id, 'gerer', sig) ? id : null;
}

/** Le profil tel qu'il est rangé dans la base : celui du cookie, nettoyé, sans le champ « commune » redondant. */
export function profilPourBase(p: ProfilVar) { const { commune: _c, ...reste } = nettoyer(p); return reste; }

const h = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const POLICE = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
function court(titre: string, paragraphes: string[], bouton: { texte: string; lien: string }, pied: string) {
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${h(titre)}</title></head>
<body style="margin:0;padding:0;background:#fffdf8;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fffdf8;"><tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;font-family:${POLICE};color:#14213d;">
<tr><td style="padding:0 0 8px;font-size:16px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#0b5a83;">Aux aguets Var</td></tr>
<tr><td style="padding:0 0 16px;font-size:28px;line-height:1.2;font-weight:700;">${h(titre)}</td></tr>
${paragraphes.map(p => `<tr><td style="padding:0 0 16px;font-size:18px;line-height:1.5;">${h(p)}</td></tr>`).join('')}
<tr><td style="padding:8px 0 32px;"><a href="${h(bouton.lien)}" style="display:inline-block;background:#b83f28;color:#ffffff;font-size:18px;font-weight:700;text-decoration:none;padding:14px 24px;">${h(bouton.texte)}</a></td></tr>
<tr><td style="padding:24px 0 8px;border-top:2px solid #14213d;font-size:16px;line-height:1.5;color:#454c63;">${h(pied)}</td></tr>
</table></td></tr></table></body></html>`;
  const texte = `${titre}\n\n${paragraphes.join('\n\n')}\n\n${bouton.texte} : ${bouton.lien}\n\n${pied}\n`;
  return { html, texte };
}

/** Mail de confirmation (double confirmation). SEC02 (revue du 14/12/2026) : ce mail part à une adresse qui n'a encore
 *  rien confirmé, tapée par n'importe qui ; il ne recopie donc aucun texte libre du cookie (les passions). Seuls restent le
 *  départ (pris dans la liste des lieux) et les thèmes de la taxonomie, que nettoyer() a déjà filtrés. */
export function mailConfirmation(lienC: string, p: ProfilVar) {
  const objet = 'Confirmez votre inscription au mail du jeudi';
  const sur = nettoyer(p);
  const dit = resume({ ...sur, passions: [] }) + (sur.passions.length ? ', avec vos centres d’intérêt' : '');
  const { html, texte } = court(objet, [
    `Vous avez demandé à recevoir chaque jeudi le programme du week-end autour de chez vous, ${dit}.`,
    "Pour que le mail parte, confirmez avec le bouton ci-dessous. Le lien reste valable 7 jours ; sans confirmation, l'adresse est effacée.",
  ], { texte: 'Je confirme', lien: lienC }, "Vous n'avez rien demandé ? Ignorez ce mail : vous ne recevrez rien d'autre.");
  return { objet, html, texte };
}
/** Une adresse déjà confirmée redemande à s'inscrire : on rappelle seulement le lien de gestion. */
export function mailDejaInscrit(lienG: string) {
  const objet = 'Vous recevez déjà le mail du jeudi';
  const { html, texte } = court(objet, [
    "Quelqu'un, sans doute vous, a demandé à recevoir le mail du jeudi d'Aux aguets Var avec cette adresse. Elle est déjà inscrite.",
    'Pour changer vos centres d’intérêt ou arrêter le mail, passez par la page de votre abonnement.',
  ], { texte: 'Gérer mon abonnement', lien: lienG }, "Vous n'avez rien demandé ? Ignorez ce mail, rien ne change.");
  return { objet, html, texte };
}
