// D13 (tests C1, 14/12/2026) : sept testeurs sur sept cherchaient un aperçu du mail de la semaine, annoncé partout et jamais
// montré. Cette route rend, pour la personne connectée, le mail tel qu'il partirait aujourd'hui (même gabarit, mêmes
// rubriques que envoi/semaine.ts), avec un bandeau qui dit que c'est un aperçu. Rien n'est envoyé ni noté comme envoyé ;
// les événements déjà reçus dans un mail précédent ne sont pas retirés, comme le fait l'envoi réel.
import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { lireProfil } from '../../lib/profil';
import { trier, chargerDonnees, enregistres, horsDAtteinte, aujourdhui, type Trie } from '../../lib/tri';
import { rendreMailSemaine } from '../../../envoi/gabarit-semaine';
import { traduire, type Langue } from '../../i18n';

const MAX_NOUVEAUX = 6;
const echappe = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export const GET: APIRoute = async ({ locals, url }) => {
  const user = locals.user;
  if (!user) return new Response(null, { status: 302, headers: { Location: '/connexion' } });
  const r = await commeUtilisateur(user.id, async c => {
    const profil = await lireProfil(c, user.id);
    if (!profil) return null;
    const donnees = await chargerDonnees(c, profil);
    const tous = await trier(c, profil, {}, donnees);
    return { profil, donnees, tous };
  });
  if (!r) return new Response(null, { status: 302, headers: { Location: '/reglages' } });
  const { profil, donnees, tous } = r;
  const l = ((profil.langue as Langue) ?? locals.langue ?? 'fr') as Langue;
  const t = traduire(l);
  const jour = aujourdhui();
  const maintenant = new Date();
  const [hP, mP] = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(maintenant).split(':').map(Number);
  const minutesParis = hP * 60 + mP;
  const vus = new Set<string>();
  const prendre = (liste: Trie[], n: number) => { const x = liste.filter(e => !vus.has(e.id)).slice(0, n); x.forEach(e => vus.add(e.id)); return x; };
  const estEcheance = (e: Trie) => !!e.date_limite && (e.type === 'appel' || e.type === 'financement');
  const commence = (e: Trie) => !estEcheance(e) && (e.prochaine < jour || (e.prochaine === jour && horsDAtteinte(e, jour, minutesParis)));
  const fin30 = new Date(jour + 'T12:00:00Z'); fin30.setUTCDate(fin30.getUTCDate() + 30);
  const gardes = prendre(enregistres(donnees, profil, tous).filter(e => !commence(e) && e.prochaine < fin30.toISOString().slice(0, 10)).sort((a, b) => a.prochaine.localeCompare(b.prochaine)), 10);
  const suivies = prendre(tous.filter(e => !commence(e) && e.raisons.some(x => x.genre === 'personne')), 10);
  const nouveauxDe = (x: Trie[]) => x.filter(e => e.zone === 'proche' && !estEcheance(e) && !e.avis && e.prochaine > jour).sort((a, b) => b.score - a.score);
  const pertinents = prendre(nouveauxDe(tous.filter(e => !e.voisin)), MAX_NOUVEAUX);
  const voisins = pertinents.length ? prendre(nouveauxDe(tous.filter(e => e.voisin)), MAX_NOUVEAUX - pertinents.length) : [];
  const parDate = (a: Trie, b: Trie) => a.prochaine.localeCompare(b.prochaine);
  const echeances = prendre(tous.filter(e => estEcheance(e) && e.zone !== 'loin').sort((a, b) => Number(!!a.voisin) - Number(!!b.voisin) || (a.date_limite ?? '').localeCompare(b.date_limite ?? '')), 4);
  const mail = rendreMailSemaine({ langue: l, semaine: jour, site: url.origin, rendezVous: [...gardes, ...suivies],
    nouveaux: [...pertinents.sort(parDate), ...voisins.sort(parDate)], aPreparer: echeances });
  const bandeau = `<div style="font:15px/1.45 system-ui,sans-serif;background:#fff3b0;color:#111;padding:12px 16px;border-bottom:2px solid #111">
<b>${echappe(t('apercu.titre'))}</b> ${echappe(t('apercu.texte'))} <a href="/reglages#mail" style="color:#111">${echappe(t('apercu.retour'))}</a></div>`;
  const corps = mail ? mail.html.replace(/<body([^>]*)>/i, `<body$1>${bandeau}`) : `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${echappe(t('apercu.titre'))}</title><body style="margin:0;background:#fff">${bandeau}<p style="font:16px/1.5 system-ui,sans-serif;padding:16px">${echappe(t('apercu.vide'))}</p></body>`;
  return new Response(corps, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' } });
};
