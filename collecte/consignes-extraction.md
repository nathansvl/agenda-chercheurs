# Extraction des événements dans les pages d'agenda qui ont changé

Lis `pages.json` : `pages` contient le texte de pages d'agenda (laboratoires, universités, lieux de débat) qui ont changé
depuis la dernière lecture ; `deja` liste les événements déjà connus (titre, date, lien) ; `aujourdhui` est la date du jour.

Pour chaque page, relève les événements de recherche ou de culture scientifique PUBLICS qui ont lieu entre `aujourdhui`
et un an plus tard, et qui ne sont pas déjà dans `deja` (même titre et même date valent identité). Toutes les disciplines comptent.
Tu peux ouvrir avec WebFetch la page propre d'un événement quand la page d'agenda n'en donne qu'un résumé : c'est le seul
cas où tu ouvres une page, et tu ne rouvres jamais la page d'agenda elle-même.

N'invente rien : titre, date, heure, lieu et intervenants recopiés tels qu'ils sont écrits ; un champ inconnu reste vide.
Écris `evenements.json` au format décrit dans `consignes-recherche.md` (champ `source_url` = l'adresse de la page d'agenda,
`source` = "agenda-surveille"), avec les citations exactes pour prix, jauge et visio. N'écris aucun autre fichier.
