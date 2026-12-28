// Le mail du jeudi de l'essai R2, rendu À BLANC pour relecture (28/12/2026) : AUCUN envoi, aucune tâche. Le mail EST la
// question : six envies avec leur nombre pour le week-end qui vient, chacune ouvre ses idées sur le site, puis trois
// idées pour la dernière réponse connue (cookie de l'essai). Espace var seulement.
import type { APIRoute } from 'astro';
import { BASE, ENVIES, ENVIE, moments, monde, comptes, selection, cinq, faitsEssai, departDit } from '../../../lib/var-essai-r2';
import { h } from '../../../lib/var-sorties';

export const GET: APIRoute = ({ locals, cookies }) => {
  if (locals.espace !== 'var') return new Response('Introuvable', { status: 404 });
  const m = monde(cookies);
  const we = moments(m.jour)[1];
  const n = comptes(m, we, { mo: '', gratuit: false, ages: [] });
  const site = 'https://var.auxaguets.org' + BASE;
  const e = m.etat.e;
  const idees = e.length ? cinq(selection(m, { moment: we, envies: e, precisions: m.etat.p, mo: '', gratuit: false, ages: [] }), 3) : [];
  const bouton = (href: string, t: string, nb: number) => `<tr><td style="padding:0 0 8px"><a href="${h(href)}" style="display:block;padding:14px 16px;border:2px solid #151515;color:#151515;text-decoration:none;font:700 18px/1.3 Arial,sans-serif">${h(t)} <span style="font-weight:400;color:#5f5f5c">(${nb})</span></a></td></tr>`;
  const envies = ENVIES.filter(x => (n.get(x.code) ?? 0) > 0).map(x => bouton(`${site}?e=${x.code}`, x.nom, n.get(x.code)!)).join('');
  const ideesHtml = idees.map(s => { const f = faitsEssai(s, m.depart); return `<tr><td style="padding:0 0 16px"><p style="margin:0;font:700 18px/1.3 Arial,sans-serif">${h(s.titre)}</p><p style="margin:4px 0 0;font:16px/1.4 Arial,sans-serif;color:#151515">${h([f.quand, f.lieu, f.route, f.prix].join(', '))}</p></td></tr>`; }).join('');
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Qu'avez-vous envie de faire ce week-end ?</title></head>
<body style="margin:0;background:#ffffff;color:#151515">
<p style="margin:0;padding:8px 16px;background:#f3e7a4;font:14px/1.4 Arial,sans-serif">Aperçu à blanc du mail du jeudi de la version d'essai : rien n'est envoyé.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;padding:24px 16px"><tr><td>
<p style="margin:0;font:700 14px/1.3 Arial,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#5f5f5c">Aux aguets Var, ${h(we.dates)}</p>
<h1 style="margin:12px 0 24px;font:700 28px/1.15 Arial,sans-serif">Qu'avez-vous envie de faire ce week-end&nbsp;?</h1>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${envies}</table>
<p style="margin:8px 0 0;font:16px/1.4 Arial,sans-serif"><a href="${h(site)}?e=tout" style="color:#151515">Me laisser surprendre</a></p>
<p style="margin:8px 0 0;font:16px/1.4 Arial,sans-serif;color:#5f5f5c">Les nombres comptent les sorties à moins d'une heure de route depuis ${h(departDit(m.depart))}.</p>
${idees.length ? `<h2 style="margin:32px 0 16px;font:700 22px/1.2 Arial,sans-serif">Comme la dernière fois&nbsp;: ${h(e.map(x => ENVIE.get(x)!.court).join(', '))}</h2><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${ideesHtml}</table><p style="margin:0;font:16px/1.4 Arial,sans-serif"><a href="${h(site)}?e=${e.join(',')}" style="color:#151515">Voir toutes les idées</a></p>` : ''}
<p style="margin:32px 0 0;font:14px/1.4 Arial,sans-serif;color:#5f5f5c">Vous recevez ce mail parce que vous vous êtes inscrit sur var.auxaguets.org. Se désinscrire en un clic. Sorties sous Licence Ouverte Etalab 2.0 (offices de tourisme, villes, DATAtourisme).</p>
</td></tr></table></body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex', 'cache-control': 'no-store' } });
};
