// Logos des sources connues, par espace (28/12/2026, décision de Nathan : rassurer le chercheur qui arrive).
//
// Règles de cette liste (page de validation : cadrage/logos-sources-28-12/index.html, hors du dépôt) :
// - Seulement des sources ACTIVES de l'espace, avec des événements à venir (compte fait le 28/12 en rôle de lecture).
// - Jamais une source coupée ou refusée (universités de Rouen et de Rennes, ADUM), ni une source dont la mention interdit la
//   reprise, ni une institution dont la charte interdit l'usage du logo par un tiers sans autorisation écrite
//   (Collège de France, Fabula, EMBL, Cambridge, Stanford, ETH Zürich, EPFL : écartés le 28/12).
// - Fichier officiel seulement (site ou kit de l'institution, sinon Wikimedia Commons avec sa licence), jamais recoloré ni
//   déformé. Seule retouche : la viewBox recadrée sur le dessin (UZH rendu en PNG, H-Net recadré et réduit).
// - Formule factuelle à l'écran (« Nous lisons les agendas publics de… »), jamais « partenaires » ni « ils nous font confiance ».
//
// RETRAIT D'UN LOGO (une structure le demande, ou une source est coupée) : ajouter son code à RETRAITS ci-dessous, avec la
// date et la raison en commentaire, puis mettre en ligne. Le logo disparaît de l'accueil et de /sources ; le fichier peut
// rester dans public/logos/sources/. Le test tests/logos-sources.test.ts vérifie qu'un code listé n'est plus affiché.
//
// AUTRE TERRITOIRE (Loire, Saint-Étienne…) : ajouter sa propre liste sous sa clé d'espace. Le Var n'a aucun logo.
import type { Espace } from '../lib/espace';

export type LogoSource = {
  code: string;            // G1, G2… (codes de la page de validation)
  nom_court: string;       // nom affiché sous le logo en L3
  alt: string;             // texte alternatif
  fichier: string;         // chemin public
  largeur: number;         // dimensions intrinsèques (proportions du dessin)
  hauteur: number;
  echelle?: number;        // correction de taille optique (1 = hauteur commune)
  min_px?: number;         // hauteur minimale exigée par la charte (CNRS 60 px, MIT 30 px)
  source_fichier: string;  // d'où vient le fichier
  charte: string;          // licence ou charte, ce qu'elle dit
};

/** Codes retirés de l'affichage, avec la date et la raison. Exemple : 'G4', // 05/01/2027 : demande de la BnF par mail */
export const RETRAITS: string[] = [];

/** Adresse donnée pour demander un retrait (ligne discrète sous les logos). */
export const ADRESSE_RETRAIT = 'bonjour@auxaguets.org';

export const LOGOS_SOURCES: Partial<Record<Espace, LogoSource[]>> = {
  chercheurs: [
    { code: 'G1', nom_court: 'Calenda', alt: 'Calenda, le calendrier des lettres et sciences humaines et sociales', fichier: '/logos/sources/calenda.svg', largeur: 427.9, hauteur: 100, echelle: 0.9,
      source_fichier: 'https://www.openedition.org/19225', charte: "Kit logo OpenEdition (2012) : versions couleur, niveaux de gris et blanche ; rien sur l'usage par un tiers." },
    { code: 'G2', nom_court: 'CNRS', alt: 'CNRS', fichier: '/logos/sources/cnrs.svg', largeur: 100, hauteur: 100, echelle: 1.6, min_px: 60,
      source_fichier: 'https://www.cnrs.fr/sites/default/files/logo/logo.svg', charte: 'Charte partenaires 2023 : jamais modifié ni réinterprété, bleu #00284b, 60 px au moins à l\'écran.' },
    { code: 'G3', nom_court: 'univ-droit', alt: 'Portail universitaire du droit (univ-droit)', fichier: '/logos/sources/univdroit.svg', largeur: 303.3, hauteur: 100, echelle: 1.3,
      source_fichier: 'https://univ-droit.fr/images/logo_vecto_rectangulairev2.svg', charte: 'Aucune charte publique.' },
    { code: 'G4', nom_court: 'BnF', alt: 'Bibliothèque nationale de France (BnF)', fichier: '/logos/sources/bnf.svg', largeur: 268.1, hauteur: 100, echelle: 1.3,
      source_fichier: 'https://www.bnf.fr/sites/default/files/logo.svg', charte: 'Aucune charte publique ; Commons : PD-textlogo, marque (File:Logo_BnF.svg).' },
    { code: 'G5', nom_court: 'H-Net', alt: 'H-Net, Humanities and Social Sciences Online', fichier: '/logos/sources/hnet.png', largeur: 144, hauteur: 144, echelle: 1.9,
      source_fichier: 'https://networks.h-net.org/themes/custom/hnet/logo.svg', charte: 'Aucune charte publique ; marque déposée aux États-Unis.' },
    { code: 'G6', nom_court: 'ENS de Lyon', alt: 'École normale supérieure de Lyon', fichier: '/logos/sources/ens-lyon.svg', largeur: 325.8, hauteur: 100, echelle: 1,
      source_fichier: 'https://www.ens-lyon.fr/themes/custom/ens_theme/logo.svg', charte: 'Aucune charte graphique publique.' },
    { code: 'G7', nom_court: 'Sorbonne Université', alt: 'Sorbonne Université', fichier: '/logos/sources/sorbonne.svg', largeur: 248.2, hauteur: 100, echelle: 1.3,
      source_fichier: 'https://www.sorbonne-universite.fr/sites/default/files/media/2019-10/logo_4.svg', charte: 'Aucune charte publique.' },
    { code: 'G8', nom_court: 'Universität Zürich', alt: 'Université de Zurich (UZH)', fichier: '/logos/sources/uzh.png', largeur: 382, hauteur: 132, echelle: 0.95,
      source_fichier: 'https://commons.wikimedia.org/wiki/File:Universität_Zürich_logo.svg', charte: 'Commons : domaine public ; manuel UZH : noir sur blanc, blanc sur noir ou sur le bleu UZH seulement.' },
    { code: 'G9', nom_court: 'MIT', alt: 'Massachusetts Institute of Technology (MIT)', fichier: '/logos/sources/mit.svg', largeur: 187.3, hauteur: 100, echelle: 1.15, min_px: 30,
      source_fichier: 'https://commons.wikimedia.org/wiki/File:MIT_2023_red_logo.svg', charte: 'Commons : PD-textlogo, marque ; brand.mit.edu : une seule couleur, 30 px de haut au moins, jamais parmi des logos de sponsors.' },
  ],
};

/** Logos à afficher pour un espace, liste de retrait appliquée. */
export function logosDe(espace: Espace): LogoSource[] {
  return (LOGOS_SOURCES[espace] ?? []).filter(l => !RETRAITS.includes(l.code));
}
