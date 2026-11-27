import type { APIRoute } from 'astro';
import { commeUtilisateur, pool } from '../../lib/db';
import { envoyer } from '../../lib/mail';
import { NOM } from '../../lib/marque';

// S5 : suppression du compte et de toutes les données, en un geste.
export const POST: APIRoute = async (ctx) => {
  const user = ctx.locals.user;
  if (!user) return ctx.redirect('/');
  const f = await ctx.request.formData();
  if (!['SUPPRIMER', 'DELETE', 'LÖSCHEN', 'ELIMINAR', 'ELIMINA'].includes(String(f.get('confirmer') ?? '').trim())) return ctx.redirect('/reglages?confirmation#donnees');
  await commeUtilisateur(user.id, async c => {
    await c.query('select app.oublier_moi()');
    for (const t of ['avis', 'ponts_gardes', 'mots_cles', 'personnes', 'jetons_agenda', 'envois', 'profils']) await c.query(`delete from ${t} where user_id = $1`, [user.id]);
  });
  // Retours et signalements : gardés sans le lien vers la personne (ils servent à améliorer l'outil).
  const a = pool('role_auth');
  await a.query('delete from "session" where "userId" = $1', [user.id]);
  // Les liens de connexion encore valides pour cette adresse ne doivent pas recréer le compte.
  await a.query('delete from verification where value like $1', ['%"email":' + JSON.stringify(String(user.email).toLowerCase()) + '%']);
  await a.query('delete from "account" where "userId" = $1', [user.id]);
  await a.query('delete from "user" where id = $1', [user.id]);
  try { await envoyer({ a: user.email, objet: ctx.locals.t('mail.suppression.objet', { nom: NOM }), texte: ctx.locals.t('mail.suppression.texte', { nom: NOM }) }); } catch {}
  ctx.cookies.delete('better-auth.session_token', { path: '/' });
  ctx.cookies.delete('__Secure-better-auth.session_token', { path: '/' });
  return ctx.redirect('/?supprime');
};
