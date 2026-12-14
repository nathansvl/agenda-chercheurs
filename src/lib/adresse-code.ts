// SEC07 (revue du 14/12/2026) : après la demande de code, l'adresse ne passe plus dans l'adresse de la page
// (/?envoye=prenom.nom%40univ.fr restait dans l'historique du navigateur et dans les journaux de Vercel). Elle est gardée
// dans un cookie httpOnly de 20 minutes, comme appareil_code, et la page reçoit /?envoye=1.
import type { AstroCookies } from 'astro';

const NOM = 'adresse_code';
const ADRESSE = /^[^\s@%]+@[^\s@%]+\.[^\s@%]+$/;

export function retenirAdresse(cookies: AstroCookies, email: string, https: boolean) {
  cookies.set(NOM, email, { path: '/', httpOnly: true, sameSite: 'lax', secure: https, maxAge: 20 * 60 });
}

/** Adresse de l'écran du code : celle du cookie ; un ancien lien « ?envoye=<adresse> » reste lu pour ne rien casser. */
export function adresseRetenue(cookies: AstroCookies, param: string | null): string | null {
  if (!param) return null;
  const c = cookies.get(NOM)?.value?.trim().toLowerCase() ?? '';
  if (ADRESSE.test(c)) return c.slice(0, 200);
  const p = param.trim().toLowerCase();
  return ADRESSE.test(p) ? p.slice(0, 200) : null;
}
