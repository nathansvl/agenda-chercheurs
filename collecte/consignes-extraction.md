# Extraction des événements dans les pages d'agenda qui ont changé

Lis `pages.json` : `pages` contient le texte de pages d'agenda (laboratoires, universités, lieux de débat) qui ont changé
depuis la dernière lecture ; `deja` liste les événements déjà connus (titre, date, lien) ; `aujourdhui` est la date du jour.

Pour chaque page, relève les événements de recherche ou de culture scientifique PUBLICS qui ont lieu entre `aujourdhui`
et un an plus tard, et qui ne sont pas déjà dans `deja` (même titre et même date valent identité). Toutes les disciplines comptent.
Tu peux ouvrir avec WebFetch la page propre d'un événement quand la page d'agenda n'en donne qu'un résumé : c'est le seul
cas où tu ouvres une page, et tu ne rouvres jamais la page d'agenda elle-même.

N'invente rien : titre, date, heure, lieu et intervenants recopiés tels qu'ils sont écrits ; un champ inconnu reste vide.
Un séminaire à plusieurs séances : une entrée par séance (titre de la séance s'il existe, sinon celui du séminaire).
Un titre légèrement différent d'un événement de `deja` à la même date : c'est le même, ne le répète pas.

Écris `evenements.json` : `{"evenements": [ {
  "id": "AAAA-MM-JJ-mots-courts", "titre": "...", "type": "colloque|seminaire|soutenance|conference|rencontre|exposition|projection|festival|atelier|appel|financement",
  "date": "AAAA-MM-JJ", "heure": "HH:MM ou vide", "fin": "HH:MM ou vide", "date_fin": "AAAA-MM-JJ si plusieurs jours, sinon vide", "date_limite": "pour un appel, sinon vide",
  "lieu": "...", "ville": "...", "pays": "FR", "en_ligne": false, "intervenants": "nom, qualité", "resume": "une ou deux phrases reprises de la page",
  "themes": ["2 à 4 mots-clés"], "lien": "adresse la plus précise (page de l'événement, sinon page d'agenda)",
  "source": "agenda-surveille", "source_url": "adresse de la page d'agenda",
  "prix": "phrase EXACTE sur le prix ou la gratuité, ou vide", "gratuit": true | false | null,
  "jauge": "phrase EXACTE sur le nombre de places, ou vide", "visio": true | false | null, "visio_citation": "phrase EXACTE, ou vide",
  "texte_source": "le passage de la page qui décrit l'événement, recopié",
  "verifie_le": "date du jour" } ] }`
Écris ce fichier même s'il n'y a aucun événement (`{"evenements": []}`). N'écris aucun autre fichier.
