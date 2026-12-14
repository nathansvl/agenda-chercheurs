// Règle unique du comptage des intérêts précis du Var (14/12/2026, choix de Nathan du 11/12 : cinq au moins). La même
// fonction sert la page et le serveur : MurInterets.astro l'embarque telle quelle dans la page (avant le moteur du mur,
// public/var-mur-moteur.js), et src/lib/var-accueil.ts l'importe pour refuser un accueil terminé sous le minimum.
// Script classique sans dépendance (pas d'export) : il pose VarPrecis sur window dans la page, sur globalThis au serveur.
//  - Un intérêt compte s'il est précis : thème ou sous-thème (un code à point, « musique.jazz »), terme du lexique ou
//    texte libre. Les 24 grands domaines (un code sans point, « musique ») ne comptent pas.
(function (racine) {
  const MIN = 5;
  /** Un choix du mur ({ code } ou { t }) compte-t-il ? */
  const compte = (ch) => !(ch && ch.code && String(ch.code).indexOf('.') < 0);
  /** Nombre d'intérêts précis d'un profil (codes de la taxonomie et passions en texte). */
  const nombre = (interets, passions) => interets.filter((c) => compte({ code: c })).length + passions.length;
  racine.VarPrecis = { MIN, compte, nombre };
})(typeof window !== 'undefined' ? window : globalThis);
