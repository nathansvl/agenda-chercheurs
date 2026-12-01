// F01 : depuis l'agenda vide, un bouton ajuste le réglage qui masque des événements (trajet, types, format) ou ajoute
// un sujet voisin proposé. Formulaire classique : marche sans JavaScript.
import type { APIRoute } from 'astro';
import { ajusterReglage, ajouterSujet, suivrePersonne } from '../../lib/profil';

export const POST: APIRoute = async (ctx) => {
  const user = ctx.locals.user;
  if (!user) return ctx.redirect('/');
  const f = await ctx.request.formData();
  const retour = String(f.get('retour') ?? '');
  const vers = /^\/(agenda|reglages)(\?|#|$)/.test(retour) && !retour.includes('//') ? retour : '/agenda';
  // Tests à l'aveugle du 01/12/2026 (T1, T2) : le champ « Ajouter » de l'agenda suit aussi une personne choisie dans
  // ses propositions (le nom part dans « personne », le texte tapé reste dans « sujet » pour le cas sans JavaScript).
  const personne = String(f.get('personne') ?? '').trim().replace(/\s+/g, ' ');
  const sujet = personne ? personne : String(f.get('sujet') ?? '').trim();
  if (personne) await suivrePersonne(user.id, personne);
  else if (sujet) await ajouterSujet(user.id, sujet);
  await ajusterReglage(user.id, {
    temps: parseInt(String(f.get('temps') ?? ''), 10) || undefined,
    types: String(f.get('types') ?? '').split(',').filter(Boolean),
    format: String(f.get('format') ?? '') || undefined,
  });
  const u = new URL(vers, ctx.url);
  // Passe 2 (P1 à P3) : suivre une personne affichait « Sujet ajouté. Ses traductions et synonymes… ».
  u.searchParams.set('ajuste', personne ? 'personne' : sujet ? 'sujet' : '1');
  // Ajouté depuis la rangée des sujets de l'agenda : on montre tout de suite les événements de ce sujet.
  if (sujet && f.get('filtrer')) u.searchParams.set('sujet', sujet);
  return ctx.redirect(u.pathname + u.search + u.hash);
};
