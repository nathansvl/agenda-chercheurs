// Connexion par le code à 6 chiffres reçu par mail (025 ; seul moyen de connexion depuis le 30/11/2026, demande de Nathan).
import type { APIRoute } from 'astro';
import { autoriserConnexion, ipDe, verifierCode } from '../lib/code-connexion';
import { retenirAdresse } from '../lib/adresse-code';

// Passe 3 (P3-04) : ouverte directement, l'adresse ramène à l'accueil au lieu d'une page introuvable.
export const GET: APIRoute = (ctx) => ctx.redirect(ctx.locals.user ? '/agenda' : '/');

export const POST: APIRoute = async (ctx) => {
  const f = await ctx.request.formData();
  const email = String(f.get('email') ?? '').trim().toLowerCase().slice(0, 200);
  const code = String(f.get('code') ?? '').slice(0, 20);
  // SEC07 (14/12/2026) : l'adresse reste dans le cookie adresse_code, jamais dans l'adresse de la page.
  const retour = '/?envoye=1';
  if (!email) return ctx.redirect('/');
  retenirAdresse(ctx.cookies, email, ctx.url.protocol === 'https:');
  // R05 (30/11/2026) : limites par IP, par adresse et globale ; les échecs sont aussi comptés sur le code lui-même (R01).
  let ip: string | undefined;
  try { ip = ctx.clientAddress; } catch {}
  if (!(await autoriserConnexion('code', email, ipDe(ctx.request, ip)))) return ctx.redirect(retour + '&code-trop');
  const v = await verifierCode(email, code, ctx.cookies.get('appareil_code')?.value);
  // 049 (espaces) : le lien interne de Better Auth est absolu (BETTER_AUTH_URL, auxaguets.org) ; ouvert tel quel depuis
  // var.auxaguets.org, il poserait la session sur l'autre site. Seuls le chemin et les paramètres sont gardés : la session
  // naît sur l'hôte où le code a été tapé.
  if ('lien' in v) { const u = new URL(v.lien, ctx.url); return ctx.redirect(u.pathname + u.search); }
  // P6-15 (passe 6) : une seconde soumission du même code arrive après la connexion (session déjà ouverte) : jamais d'erreur.
  if (ctx.locals.user && ctx.locals.user.email?.toLowerCase() === email) return ctx.redirect('/agenda');
  return ctx.redirect(retour + (v.etat === 'faux' ? '&code-faux' : v.etat === 'autre_appareil' ? '&code-ailleurs' : '&code-perime'));
};
