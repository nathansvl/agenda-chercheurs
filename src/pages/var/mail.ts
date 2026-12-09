// Mail de la semaine du Var, rendu pour relecture avec le profil du visiteur (cookie aa_var). AUCUN envoi : l'envoi du
// jeudi n'est pas branché (src/lib/var-mail-semaine.ts). Espace var seulement.
import type { APIRoute } from 'astro';
import { mailSemaine } from '../../lib/var-mail-semaine';
import { lireProfil } from '../../lib/var-profil';
// Les pictos du mail pointent vers le site en ligne ; l'aperçu les sert depuis l'hôte qui le montre (local compris), pour
// voir un picto neuf avant sa mise en ligne.
export const GET: APIRoute = ({ locals, cookies }) => locals.espace !== 'var'
  ? new Response('Introuvable', { status: 404 })
  : new Response(mailSemaine(lireProfil(cookies)).replaceAll('https://var.auxaguets.org/mail/pictos/', '/mail/pictos/'), { headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex', 'cache-control': 'no-store' } });
