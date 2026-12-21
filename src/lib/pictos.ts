// Jeu d'icônes J1 « le trait », choisi par Nathan le 02/12/2026 (cadrage/pictos/index.html : planche, noms, règles d'emploi).
// Seule source des pictogrammes du site : aucune icône n'est dessinée ailleurs. Grille de 16, trait de 1,5, bouts et angles
// carrés (svg.ico dans global.css) ; `p` = partie pleine, `ps` = pleine et tracée.
// Règles d'emploi : une fonction, une icône, toujours la même. Aucune icône sur l'étiquette jaune d'un sujet (le fond suffit),
// la silhouette seulement pour une personne suivie ; l'œil est réservé à Masquer (œil barré) et Afficher (œil ouvert).
export const PICTOS = {
  // F01 à F19 : les fonctions phares
  sujet: '<path d="M1.75 2.75h7.5l5 5.25-5 5.25h-7.5z"/><path class="p" d="M4 7h2v2H4z"/>',
  personne: '<circle cx="8" cy="4.75" r="2.75"/><path d="M2.75 14.25 4 9.75h8l1.25 4.5z"/>',
  trajet: '<path d="M8 14.75 3.9 8.9A5 5 0 1 1 12.1 8.9z"/><circle cx="8" cy="6" r="1.75"/>',
  visio: '<path d="M1.75 4.25h8.5v7.5h-8.5zM10.25 7l4-2.25v6.5l-4-2.25"/>',
  type: '<path d="M2 2h5v5H2zM2 9h5v5H2zM9 9h5v5H9z"/><path class="p" d="M8.25 1.25h6.5v6.5h-6.5z"/>',
  enregistrer: '<path d="M3.75 1.75h8.5v12.5L8 11l-4.25 3.25z"/>',
  masquer: '<path d="M1.25 8Q8 .5 14.75 8Q8 15.5 1.25 8z"/><circle cx="8" cy="8" r="2"/><path d="M2.25 13.75 13.75 2.25"/>',
  afficher: '<path d="M1.25 8Q8 .5 14.75 8Q8 15.5 1.25 8z"/><circle cx="8" cy="8" r="2"/>',
  ajouter_cal: '<path d="M2 3h12v11H2zM2 6.5h12M5 1.25V4M11 1.25V4M8 8.25v4M6 10.25h4"/>',
  abonner_cal: '<path d="M2 3h12v11H2zM2 6.5h12M5 1.25V4M11 1.25V4"/><path class="p" d="M4 8.5h2v1.75H4zM7 8.5h2v1.75H7zM10 8.5h2v1.75h-2zM4 11.25h2V13H4zM7 11.25h2V13H7zM10 11.25h2V13h-2z"/>',
  plus_loin: '<path d="M2.25 3v10M2.25 8h11.75M10.75 4.75 14 8l-3.25 3.25"/>',
  date_limite: '<path d="M3.5 1.75h9M3.5 14.25h9M4.75 1.75v2.5L8 8l3.25-3.75v-2.5M4.75 14.25v-2.5L8 8l3.25 3.75v2.5"/><path class="p" d="M6 13.5 8 10.75l2 2.75z"/>',
  mail: '<path d="M1.5 3.25h13v9.5h-13z"/><path d="M1.5 3.75 8 9l6.5-5.25"/>',
  pont: '<path d="M.75 4.75h14.5M2.75 4.75v9.5M13.25 4.75v9.5M2.75 14.25A5.25 7.75 0 0 1 13.25 14.25"/>',
  chercher: '<circle cx="6.75" cy="6.75" r="4.75"/><path d="M10.25 10.25 14.5 14.5"/>',
  reglages: '<path d="M1.5 4.5h13M1.5 11.5h13"/><path class="ps" d="M4 2.5h3v4H4zM9 9.5h3v4H9z"/>',
  partager: '<path d="M5.25 5.75h-2.5v8.5h10.5v-8.5h-2.5M8 10.25V1.75M5.25 4.5 8 1.75l2.75 2.75"/>',
  externe: '<path d="M5 2.75h8.25V11M13.25 2.75 2.75 13.25"/>',
  intervenants: '<path d="M6 1.75h4v7H6z"/><path d="M3.5 6.75v1.5a4.5 4.5 0 0 0 9 0v-1.5M8 12.75v2M5.25 14.75h5.5"/>',
  eviter: '<circle cx="8" cy="8" r="6.25"/><path d="M4.5 8h7"/>',
  // Outils de l'interface, au même trait (aucune fonction phare)
  ajouter: '<path d="M8 2.5v11M2.5 8h11"/>',
  fermer: '<path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/>',
  menu: '<path d="M2 4h12M2 8h12M2 12h12"/>',
  haut: '<path d="M8 13.75V2.75M3 7.75l5-5 5 5"/>',
  // 11/12/2026 : tracé remonté de 1 pour tomber sur le centre des capitales du libellé voisin (« Détails ») ; centre du tracé à
  // y = 7,25, centre de rotation de « Replier » (interactions.css).
  deplier: '<path d="M3.5 5 8 9.5 12.5 5"/>',
  // Lot des micro-interactions (02/12/2026) : retours « Plus comme ça » et « Pas pour moi », lien à copier, dispositions.
  plus_comme: '<path d="M1.75 7.25h3v7h-3zM4.75 7.75 7.5 1.75h.75a1.5 1.5 0 0 1 1.5 1.75l-.5 2.75h4.5l-1.5 8h-7.5"/>',
  pas_pour_moi: '<path d="M14.25 8.75h-3v-7h3zM11.25 8.25 8.5 14.25h-.75a1.5 1.5 0 0 1-1.5-1.75l.5-2.75h-4.5l1.5-8h7.5"/>',
  lien: '<path d="M7 5 8.75 3.25a2.47 2.47 0 0 1 3.5 3.5L10.5 8.5M9 11l-1.75 1.75a2.47 2.47 0 0 1-3.5-3.5L5.5 7.5M6.25 9.75l3.5-3.5"/>',
  disp_confortable: '<path d="M1.75 2.25h12.5v5h-12.5zM1.75 8.75h12.5v5h-12.5z"/>',
  disp_compacte: '<path d="M1.75 2.75h12.5M1.75 6.25h12.5M1.75 9.75h12.5M1.75 13.25h12.5"/>',
  disp_planning: '<path d="M1.75 2.75h12.5M1.75 6.25h2.5M6.25 6.25h8M1.75 9.75h2.5M6.25 9.75h8M1.75 13.25h2.5M6.25 13.25h8"/>',
  langue: '<circle cx="8" cy="8" r="6.25"/><path d="M1.75 8h12.5M8 1.75c2 2 2.75 4 2.75 6.25S10 12.25 8 14.25M8 1.75C6 3.75 5.25 5.75 5.25 8S6 12.25 8 14.25"/>',
  lune: '<path d="M13.5 10.2A6 6 0 0 1 5.8 2.5a6 6 0 1 0 7.7 7.7z"/>',
  soleil: '<path d="M5 5h6v6H5zM8 .75v2M8 13.25v2M.75 8h2M13.25 8h2M2.9 2.9l1.4 1.4M11.7 11.7l1.4 1.4M2.9 13.1l1.4-1.4M11.7 4.3l1.4-1.4"/>',
  telephone: '<path d="M4 1.75h8v12.5H4z"/><path d="M7 11.75h2"/>',
  // Lot du Var (09/12/2026), même dessin. Le lieu d'une sortie garde l'épingle « trajet » des chercheurs ; le lieu de départ
  // de la personne est la maison ; le temps de route, la voiture.
  depart: '<path d="M2 7.25 8 2l6 5.25M3.75 6v8.25h8.5V6"/><path class="p" d="M7 10.5h2v3.75H7z"/>',
  voiture: '<path d="M1.75 11.25v-3l1.5-4h9.5l1.5 4v3zM1.75 8.25h12.5"/><path class="p" d="M3.25 11.25h2.5v2.5h-2.5zM10.25 11.25h2.5v2.5h-2.5z"/>',
  heure: '<circle cx="8" cy="8" r="6.25"/><path d="M8 4.25V8h3"/>',
  calendrier: '<path d="M2 3h12v11H2zM2 6.5h12M5 1.25V4M11 1.25V4"/><path class="p" d="M4 8.5h2v1.75H4z"/>',
  gratuit: '<path d="M11.5 4.25a4.25 4.25 0 1 0 0 7.5M2.5 6.75h6M2.5 9.25h6M2.25 13.75 13.75 2.25"/>',
  // E6 (21/12/2026) : prix d'une fiche, payant ou non dit ; le même signe que « gratuit », sans la barre.
  prix: '<path d="M11.5 4.25a4.25 4.25 0 1 0 0 7.5M2.5 6.75h6M2.5 9.25h6"/>',
  enfants: '<circle cx="5" cy="4.5" r="2"/><path d="M1.75 11.5 2.75 8h4.5l1 3.5z"/><circle cx="11.5" cy="7.75" r="1.5"/><path d="M9.25 13.75l.75-3h3l.75 3z"/>',
  trier: '<path d="M4.5 2.25v11.5M1.75 11 4.5 13.75 7.25 11M11.5 13.75V2.25M8.75 5 11.5 2.25 14.25 5"/>',
  filtre: '<path d="M1.75 2.75h12.5L9.5 8.5v4.75l-3 1.5V8.5z"/>',
  // AFF19 (revue du 14/12/2026) : « Pour te déplacer » reprenait l'épingle de « Mon trajet », et « Mon compte » n'avait aucun picto.
  train: '<path d="M3.75 1.75h8.5v9.5h-8.5zM3.75 7h8.5M5.25 13.75l1.25-2.5M10.75 13.75l-1.25-2.5"/><path class="p" d="M5.25 8.75h1.5v1h-1.5zM9.25 8.75h1.5v1h-1.5z"/>',
  compte: '<path d="M1.75 3.25h12.5v9.5H1.75z"/><circle cx="5.5" cy="6.75" r="1.5"/><path d="M3.5 10.75 4 9.25h3l.5 1.5zM9.5 6.5h3M9.5 9h3"/>',
  billet: '<path d="M1.75 4h12.5v2.25a1.75 1.75 0 0 0 0 3.5V12H1.75V9.75a1.75 1.75 0 0 0 0-3.5z"/><path d="M10 4.75v1.5M10 7.25v1.5M10 9.75v1.5"/>',
  // 14/12/2026 (idée du responsable d'univ-droit) : filtre « En France ou à l'étranger » (drapeau ; le globe reste à la langue)
  // et mention « formation continue » dans les accès d'une fiche (mortier).
  pays: '<path d="M3 14.75V1.5M3 2.25h10l-2.25 3.25L13 8.75H3"/>',
  formation: '<path d="M.75 6 8 2.75 15.25 6 8 9.25z"/><path d="M4 7.75v3.5q4 2.5 8 0v-3.5M14.25 6.5v4.25"/>',
} as const;

export type NomPicto = keyof typeof PICTOS;

/** Le SVG complet d'un pictogramme, décoratif (aria-hidden) : le libellé voisin dit la fonction. */
export function picto(nom: NomPicto, classe = ''): string {
  return `<svg class="ico ico-${nom}${classe ? ' ' + classe : ''}" viewBox="0 0 16 16" aria-hidden="true" focusable="false">${PICTOS[nom]}</svg>`;
}
