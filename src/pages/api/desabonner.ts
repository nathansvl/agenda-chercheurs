// Désinscription du mail de la semaine en un clic (07/12/2026, RFC 8058). Gmail et Yahoo envoient un POST
// « List-Unsubscribe=One-Click » à cette adresse quand la personne touche « Se désabonner » ; un GET (lien ouvert dans un
// navigateur, ou préchargé par un antivirus) ne désinscrit pas : il montre un bouton qui envoie ce même POST.
import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { signatureValide } from '../../lib/desabo';
import { noter } from '../../lib/usage';
import { traduire, langueDepuis } from '../../i18n';

export const prerender = false;
const echap = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const page = (titre: string, corps: string, status = 200) => new Response(
  `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${echap(titre)}</title>` +
  `<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 16px;line-height:1.5;color:#111;background:#fff}button{font:inherit;font-weight:700;padding:12px 20px;border:0;background:#111;color:#fff;cursor:pointer}a{color:inherit}@media (prefers-color-scheme:dark){body{background:#121212;color:#eee}button{background:#eee;color:#111}}</style></head><body>${corps}</body></html>`,
  { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });

const lire = (u: URL) => ({ uid: (u.searchParams.get('u') ?? '').slice(0, 80), sig: (u.searchParams.get('j') ?? '').slice(0, 64) });

export const GET: APIRoute = ({ url, request, cookies }) => {
  const t = traduire(langueDepuis(request, cookies.get('langue')?.value));
  const { uid, sig } = lire(url);
  if (!uid || !signatureValide(uid, sig)) return page(t('desabo.titre'), `<p>${echap(t('desabo.lien_invalide'))}</p><p><a href="/reglages#mail">${echap(t('desabo.reglages'))}</a></p>`, 400);
  return page(t('desabo.titre'), `<h1>${echap(t('desabo.titre'))}</h1><p>${echap(t('desabo.question'))}</p><form method="post"><button type="submit">${echap(t('desabo.bouton'))}</button></form>`);
};

export const POST: APIRoute = async ({ url, request, cookies }) => {
  const t = traduire(langueDepuis(request, cookies.get('langue')?.value));
  const { uid, sig } = lire(url);
  if (!uid || !signatureValide(uid, sig)) return page(t('desabo.titre'), `<p>${echap(t('desabo.lien_invalide'))}</p>`, 400);
  const avant = await commeUtilisateur(uid, async c => {
    const r = (await c.query('select recevoir_mail from profils where user_id = $1', [uid])).rows[0];
    if (r?.recevoir_mail) await c.query('update profils set recevoir_mail = false, maj_le = now() where user_id = $1', [uid]);
    return r?.recevoir_mail ?? null;
  });
  if (avant) noter(uid, { type: 'reglage', cible: 'recevoir_mail', page: '/api/desabonner', valeur: { avant: true, apres: false, par: 'un-clic' } });
  return page(t('desabo.titre'), `<h1>${echap(t('desabo.fait'))}</h1><p><a href="/reglages#mail">${echap(t('desabo.reglages'))}</a></p>`);
};
