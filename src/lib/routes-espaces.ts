// Pages réservées aux chercheurs (28/12/2026, N22 de l'essai R2, tour 2 ; étanchéité stricte, décision de Nathan).
// Sur un autre espace (var.auxaguets.org), elles n'ont pas de version propre : le middleware renvoie vers /bienvenue au
// lieu de servir le contenu des chercheurs. Une adresse inconnue donne la page introuvable de l'espace (src/pages/404.astro).
// Une page du Var ajoutée plus tard sous une de ces adresses doit être retirée d'ici.
export const PAGES_CHERCHEURS = [
  '/agenda', '/comment-ca-marche', '/qui-est-derriere', '/soutenir', '/sources', '/nouveautes', '/organisateurs',
  '/retours', '/signaler', '/connexion', '/connexion-code', '/deconnexion',
] as const;

/** Vrai si le chemin est une page des chercheurs sans version dans les autres espaces. */
export function pageChercheursSeulement(chemin: string): boolean {
  const c = chemin.replace(/\/+$/, '') || '/';
  return (PAGES_CHERCHEURS as readonly string[]).includes(c);
}
