// F01 : depuis l'agenda vide, un bouton ajuste le réglage qui masque des événements (trajet, types, format) ou ajoute
// un sujet voisin proposé. Formulaire classique : marche sans JavaScript.
import type { APIRoute } from 'astro';
import { ajusterReglage, ajouterSujet } from '../../lib/profil';

export const POST: APIRoute = async (ctx) => {
  const user = ctx.locals.user;
  if (!user) return ctx.redirect('/');
  const f = await ctx.request.formData();
  const retour = String(f.get('retour') ?? '');
  const vers = /^\/(agenda|reglages)(\?|#|$)/.test(retour) && !retour.includes('//') ? retour : '/agenda';
  const sujet = String(f.get('sujet') ?? '').trim();
  if (sujet) await ajouterSujet(user.id, sujet);
  await ajusterReglage(user.id, {
    temps: parseInt(String(f.get('temps') ?? ''), 10) || undefined,
    types: String(f.get('types') ?? '').split(',').filter(Boolean),
    format: String(f.get('format') ?? '') || undefined,
  });
  const u = new URL(vers, ctx.url);
  u.searchParams.set('ajuste', sujet ? 'sujet' : '1');
  // Ajouté depuis la rangée des sujets de l'agenda : on montre tout de suite les événements de ce sujet.
  if (sujet && f.get('filtrer')) u.searchParams.set('sujet', sujet);
  return ctx.redirect(u.pathname + u.search + u.hash);
};
