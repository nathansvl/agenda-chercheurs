import type { APIRoute } from 'astro';
import { commeUtilisateur, pool } from '../../lib/db';
import { envoyer } from '../../lib/mail';
import { NOM } from '../../lib/marque';
import { effacerCode } from '../../lib/code-connexion';

// S5 : suppression du compte et de toutes les données, en un geste.
export const POST: APIRoute = async (ctx) => {
  const user = ctx.locals.user;
  if (!user) return ctx.redirect('/');
  const f = await ctx.request.formData();
  if (!['SUPPRIMER', 'DELETE', 'LÖSCHEN', 'ELIMINAR', 'ELIMINA'].includes(String(f.get('confirmer') ?? '').trim())) return ctx.redirect('/reglages?confirmation#donnees');
  await commeUtilisateur(user.id, async c => {
    // 049 (espaces) : les règles par ligne ne montrent que l'espace courant ; app.supprimer_mes_donnees efface la personne
    // dans tous les espaces (mêmes tables, retours et signalements gardés sans lien, comme oublier_moi).
    await c.query('select app.supprimer_mes_donnees()');
  });
  // Retours et signalements : gardés sans le lien vers la personne (ils servent à améliorer l'outil).
  const a = pool('role_auth');
  await a.query('delete from "session" where "userId" = $1', [user.id]);
  // Les liens de connexion encore valides pour cette adresse ne doivent pas recréer le compte.
  // R06 (30/11/2026) : comparaison exacte, plus de LIKE (le « _ » d'une adresse touchait aussi les adresses voisines).
  const email = String(user.email).toLowerCase();
  await a.query(`delete from verification where case when left(value, 1) = '{' then value::jsonb->>'email' end = $1`, [email]);
  // R22 (30/11/2026) : le code de connexion en attente (haché de l'adresse, lien chiffré) part avec le compte.
  await effacerCode(email);
  await a.query('delete from "account" where "userId" = $1', [user.id]);
  await a.query('delete from "user" where id = $1', [user.id]);
  try { await envoyer({ a: user.email, objet: ctx.locals.t('mail.suppression.objet', { nom: NOM }), texte: ctx.locals.t('mail.suppression.texte', { nom: NOM }) }); } catch {}
  ctx.cookies.delete('better-auth.session_token', { path: '/' });
  ctx.cookies.delete('__Secure-better-auth.session_token', { path: '/' });
  return ctx.redirect('/?supprime');
};
