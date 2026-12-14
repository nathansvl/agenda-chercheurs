// D13 (tests C1, 14/12/2026) : sept testeurs sur sept cherchaient un aperçu du mail de la semaine, annoncé partout et jamais
// montré. Cette route rend, pour la personne connectée, le mail tel qu'il partirait aujourd'hui (même gabarit, mêmes
// rubriques que envoi/semaine.ts), avec un bandeau qui dit que c'est un aperçu. Rien n'est envoyé ni noté comme envoyé ;
// les événements déjà reçus dans un mail précédent ne sont pas retirés, comme le fait l'envoi réel.
// LOG06 (revue du 14/12/2026) : rubriques, ponts, ligne « complète ton profil » et décision d'envoi viennent de la même
// fonction que l'envoi réel (envoi/contenu-semaine.ts) ; quand l'envoi n'en enverrait pas, l'aperçu le dit (apercu.vide).
import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { lireProfil } from '../../lib/profil';
import { trier, chargerDonnees, aujourdhui, estOeuvre } from '../../lib/tri';
import { contenuMailSemaine, profilIncomplet } from '../../../envoi/contenu-semaine';
import { rendreMailSemaine } from '../../../envoi/gabarit-semaine';
import { COUTS_DONS } from '../../lib/couts-dons';
import { traduire, type Langue } from '../../i18n';

const echappe = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export const GET: APIRoute = async ({ locals, url }) => {
  const user = locals.user;
  if (!user) return new Response(null, { status: 302, headers: { Location: '/connexion' } });
  const r = await commeUtilisateur(user.id, async c => {
    const profil = await lireProfil(c, user.id);
    if (!profil) return null;
    const donnees = await chargerDonnees(c, profil);
    const tous = (await trier(c, profil, {}, donnees)).filter(e => !estOeuvre(e));  // œuvres hors du mail (062)
    const ferme = (await c.query('select encart_profil from profils where user_id = $1', [user.id]).catch(() => ({ rows: [] as any[] }))).rows[0]?.encart_profil;
    return { profil, donnees, tous, ferme };
  });
  if (!r) return new Response(null, { status: 302, headers: { Location: '/reglages' } });
  const { profil, donnees, tous, ferme } = r;
  const l = ((profil.langue as Langue) ?? locals.langue ?? 'fr') as Langue;
  const t = traduire(l);
  const jour = aujourdhui();
  const maintenant = new Date();
  const [hP, mP] = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(maintenant).split(':').map(Number);
  const minutesParis = hP * 60 + mP;
  const contenu = contenuMailSemaine(tous, donnees, profil, new Set(), jour, minutesParis);
  const mail = contenu.part ? rendreMailSemaine({ langue: l, semaine: jour, site: url.origin, rendezVous: contenu.rendezVous,
    nouveaux: contenu.nouveaux, aPreparer: contenu.aPreparer, completer: profilIncomplet(profil) && !ferme, coutsDons: COUTS_DONS }) : null;
  const bandeau = `<div style="font:15px/1.45 system-ui,sans-serif;background:#fff3b0;color:#111;padding:12px 16px;border-bottom:2px solid #111">
<b>${echappe(t('apercu.titre'))}</b> ${echappe(t('apercu.texte'))} <a href="/reglages#mail" style="color:#111">${echappe(t('apercu.retour'))}</a></div>`;
  const corps = mail ? mail.html.replace(/<body([^>]*)>/i, `<body$1>${bandeau}`) : `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${echappe(t('apercu.titre'))}</title><body style="margin:0;background:#fff">${bandeau}<p style="font:16px/1.5 system-ui,sans-serif;padding:16px">${echappe(t('apercu.vide'))}</p></body>`;
  return new Response(corps, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' } });
};
