import type { APIRoute } from 'astro';

// robots.txt, un par domaine (01/01/2027 ; il répondait 404 sur les deux). Choix :
// - tout est autorisé, sauf ce qui n'a rien à faire dans un moteur : l'API (réponses JSON, flux .ics à jeton, pixel
//   d'ouverture des mails), l'administration, et les pages propres à un compte ou à un abonné (réglages, code de
//   connexion, déconnexion, gestion d'abonnement par lien personnel). La coque de l'agenda et les essais de variantes
//   sont des états intermédiaires.
// - le Var garde tout le reste autorisé : ses pages portent encore « noindex » (avant l'ouverture au public), et un
//   moteur doit pouvoir les lire pour voir cette consigne ; une page interdite ici resterait indexable par ses liens.
// - pas de ligne Sitemap : le site n'en a pas.
// Robots qui servent à entraîner des modèles : rien de particulier ici, la décision revient à Nathan.
const COMMUN = ['/api/', '/admin/'];
const PAR_ESPACE: Record<string, string[]> = {
  chercheurs: ['/reglages', '/connexion-code', '/deconnexion', '/coque-agenda/', '/essais/', '/abonnement/'],
  var: ['/abonnement/gerer', '/abonnement/confirmer', '/essais/'],
};

export const GET: APIRoute = ({ locals }) => {
  const interdits = [...COMMUN, ...(PAR_ESPACE[locals.espace] ?? [])];
  const texte = ['User-agent: *', ...interdits.map((c) => `Disallow: ${c}`), 'Allow: /', ''].join('\n');
  return new Response(texte, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
};
