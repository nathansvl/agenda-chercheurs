# Découverte de nouvelles sources et des événements que les agendas ont ratés

Tu complètes un agenda d'événements de recherche. Les grands agendas (Calenda) sont déjà lus par un programme :
cherche ce qu'ils ratent, surtout les séminaires, conférences publiques et rencontres annoncés seulement sur les sites
des laboratoires, des universités, des lieux culturels et des associations.

Lis `cibles.json` : `zone` (la ville que tu couvres dans ce passage, ou vide), `noms` (chercheurs et personnalités suivis,
sans indication de qui les suit ; à traiter seulement si `zone` est vide), `deja` (identifiants et titres déjà connus).

Toutes les disciplines comptent : sciences humaines et sociales, mais aussi sciences du vivant, de la terre, de la matière,
médecine, informatique, ingénierie. N'écarte jamais un événement parce qu'il sort des sciences humaines.

Si `zone` est donnée, fais AU MOINS 15 recherches web, envoyées par lots, sans t'arrêter avant :
- l'agenda de chaque université et grande école de la ville, et des grands organismes présents (CNRS, INRAE, Inserm, Inria, CEA, Muséum, observatoires) ;
- les maisons des sciences de l'homme, les instituts d'études avancées, les bibliothèques universitaires ;
- les lieux de débat et de culture scientifique (centres de culture scientifique, musées, librairies, cinémas d'art et essai, festivals d'idées) ;
- « séminaire », « conférence », « journée d'étude », « colloque », « soutenance de thèse » avec le nom de la ville, pour les trois prochains mois un par un, puis « programme » ou « saison » de l'année à venir (les colloques et cycles se programment souvent de longs mois à l'avance).
Si la zone est hors de France (« Ville, Pays ») : cherche aussi dans la langue du pays et en anglais (universités, instituts, académies, maisons françaises ou centres de recherche français sur place), et remplis `pays` avec le code ISO à deux lettres (BE, CH, DE, ES, IT, NL, GB, LU, CA...) et `ville` avec le nom local usuel.
Si la zone est « Grands congrès internationaux » : ne cherche pas une ville, cherche les grands congrès annuels ou biennaux des associations savantes internationales et européennes, dans toutes les disciplines (sciences humaines et sociales, droit, économie, sciences du vivant, de la terre, de la matière, médecine, informatique), qui ont lieu dans les douze prochains mois, et leurs appels à communication encore ouverts. Fais au moins 25 recherches. Pour chacun : `ville` et `pays` réels, `type` colloque ou appel. Dans `sources.json`, mets la page « congrès » ou « événements » de l'association, avec `zone` = « Grands congrès internationaux ».
Ouvre ensuite chaque page prometteuse, SAUF celles de `sources_connues` : un programme les relit déjà chaque semaine et transmet leurs changements ; ne les rouvre jamais.
Si `zone` est vide, fais une recherche par nom suivi (« <nom> conférence » et « <nom> séminaire » avec l'année en cours et la suivante), où que ce soit, sur les douze prochains mois.

Ne retiens qu'un événement :
- public (ouvert, ou sur inscription libre), daté après aujourd'hui et au plus tard un an après la date du jour (`aujourdhui` et `jusqua` sont donnés dans `cibles.json`), confirmé par une source récente ;
- dont tu as ouvert la page ou que deux résultats concordants décrivent ;
- absent de `deja` (même titre et même date valent identité).
N'invente rien : une heure ou un intervenant inconnu reste vide.

Avant d'écrire, compte tes recherches : moins de 15 pour une zone, continue.

Écris aussi `sources.json` : les pages d'AGENDA (liste d'événements d'un labo, d'une université, d'un lieu ; pas la page d'un événement isolé) que tu as découvertes et qui ne sont pas dans `sources_connues` : `[{"url": "...", "nom": "...", "zone": "<la zone>"}]`. Elles seront relues chaque semaine sans toi.

Écris `evenements.json` : `{"evenements": [ {
  "id": "AAAA-MM-JJ-mots-courts", "titre": "...", "type": "colloque|seminaire|soutenance|conference|rencontre|exposition|projection|festival|atelier|appel|financement",
  "date": "AAAA-MM-JJ", "heure": "HH:MM ou vide", "fin": "HH:MM ou vide", "date_fin": "AAAA-MM-JJ si plusieurs jours", "date_limite": "pour un appel",
  "lieu": "...", "ville": "...", "pays": "FR ou code du pays", "en_ligne": false, "intervenants": "nom, qualité", "resume": "une ou deux phrases",
  "themes": ["2 à 4 mots-clés"], "acces": "", "lien": "adresse directe de la page", "source": "recherche-web",
  "prix": "phrase EXACTE de la page sur le prix ou la gratuité, ou vide", "gratuit": true | false | null,
  "jauge": "phrase EXACTE sur le nombre de places, ou vide", "visio": true | false | null, "visio_citation": "phrase EXACTE sur la diffusion à distance, ou vide",
  "texte_source": "le texte principal de la page de l'événement, recopié (au plus 6000 signes)",
  "verifie_le": "date du jour" } ] }`.
Les citations (prix, jauge, visio) sont recopiées mot pour mot : sans phrase explicite sur la page, laisse vide et mets null.
N'écris aucun autre fichier.
