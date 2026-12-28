// Inscription au mail du jeudi depuis l'essai R2 (28/12/2026) : RIEN n'est enregistré. L'essai ne doit rien écrire en
// base ; la vraie inscription reste celle du site. La réponse le dit honnêtement à qui l'aurait envoyée.
import type { APIRoute } from 'astro';
import { BASE } from '../../../lib/var-essai-r2';
export const POST: APIRoute = ({ locals }) => locals.espace !== 'var'
  ? new Response('Introuvable', { status: 404 })
  : new Response(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Mail du jeudi | Aux aguets Var</title></head><body style="font:18px/1.45 system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 16px"><h1>Merci</h1><p>Cette page est une version d'essai : votre adresse n'a pas été enregistrée. Pour recevoir le mail du jeudi, inscrivez-vous sur <a href="/">var.auxaguets.org</a>.</p><p><a href="${BASE}">Revenir aux sorties</a></p></body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex', 'cache-control': 'no-store' } });
