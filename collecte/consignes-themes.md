# Recherche complémentaire sur des thèmes qui trouvent trop peu d'événements

Tu complètes un agenda d'événements de recherche. Des personnes se sont inscrites avec les thèmes ci-dessous, et l'agenda
n'a presque rien pour eux : trouve les événements à venir qui leur correspondent, et surtout les AGENDAS qui en publient,
pour qu'ils soient ensuite relus chaque semaine.

Lis `cibles.json` :
- `themes` : les thèmes à couvrir (`genre` « domaine » pour une discipline, « sujet » pour un sujet précis), sans indication de qui les a demandés ;
- `region` : la commune de départ des personnes concernées (peut être vide) ;
- `deja` : événements déjà connus (même titre et même date valent identité) ;
- `sources_connues` : agendas déjà relus chaque semaine, à ne jamais rouvrir ;
- `aujourdhui`, `jusqua` : la fenêtre de dates.

Toutes les disciplines comptent, à égalité : sciences humaines et sociales, droit, économie, sciences du vivant, de la terre et de
la mer, de la matière, médecine, informatique, ingénierie. Les sources propres à chaque discipline sont souvent hors des
circuits des sciences humaines : organismes de recherche (CNRS, Inrae, Inserm, Inria, CEA, Ifremer, IRD, Cnes, BRGM, observatoires,
stations marines et biologiques), sociétés savantes, écoles doctorales, laboratoires, facultés, barreaux et juridictions pour le droit,
hôpitaux universitaires pour la médecine.

Pour chaque thème, fais au moins 3 recherches web, dans la langue du thème ET dans l'autre (français et anglais) :
1. près de `region` (la ville, sa région, les villes à moins de trois heures) : « <thème> séminaire », « <thème> colloque »,
   « <thème> journée d'étude » avec le nom de la ville ou de la région ;
2. en France et en Europe : les colloques, congrès et écoles d'été du domaine dans les douze prochains mois, et leurs appels à communication encore ouverts ;
3. les agendas : laboratoires, équipes, sociétés savantes et réseaux du domaine qui publient une page « séminaires » ou « événements ».
Au total, au moins 20 recherches. Ouvre ensuite chaque page prometteuse, SAUF celles de `sources_connues`.

Ne retiens qu'un événement :
- public (ouvert, ou sur inscription libre), daté entre `aujourdhui` et `jusqua`, confirmé par une page récente. Un séminaire
  de laboratoire ou d'équipe annoncé sur une page publique compte comme public, sauf mention contraire (« réservé », « interne ») ;
- qui correspond à un thème :
  - pour un `domaine` (une discipline), tout événement de cette discipline compte : séminaires, colloques, journées d'étude, soutenances ;
  - pour un `sujet` précis, le sujet ou un synonyme clair dans le titre ou le programme ; et si le sujet est trop pointu pour avoir
    ses propres événements (une espèce, une technique), les événements du champ qui l'englobe directement comptent aussi
    (pour « nudibranches » : biologie des invertébrés marins, malacologie, écologie benthique) ;
  - un sujet qui nomme un pays ou une aire (« droit américain », « études chinoises ») couvre aussi ce qui porte sur ses
    institutions, sa vie politique et son histoire récente (pour les États-Unis : présidence, Cour suprême, Congrès, élections) ;
    cherche-le aussi auprès des centres et sociétés savantes consacrés à cette aire, en France comme à l'étranger ;
  - jamais un mot pris au hasard dans une page sans rapport ;
- dont tu as ouvert la page ou que deux résultats concordants décrivent ;
- absent de `deja`.
N'invente rien : une heure ou un intervenant inconnu reste vide.

Écris `sources.json` : les pages d'AGENDA découvertes (liste d'événements d'un labo, d'une société savante, d'un organisme ; pas
la page d'un événement isolé), absentes de `sources_connues` : `[{"url": "...", "nom": "...", "zone": "<ville de l'agenda, ou « Thème : <thème> » s'il n'a pas de ville>"}]`.

Écris `evenements.json` au même format que d'habitude : `{"evenements": [ {
  "id": "AAAA-MM-JJ-mots-courts", "titre": "...", "type": "colloque|seminaire|soutenance|conference|rencontre|exposition|projection|festival|atelier|appel|financement",
  "date": "AAAA-MM-JJ", "heure": "HH:MM ou vide", "fin": "HH:MM ou vide", "date_fin": "AAAA-MM-JJ si plusieurs jours", "date_limite": "pour un appel",
  "lieu": "...", "ville": "...", "pays": "FR ou code du pays", "en_ligne": false, "intervenants": "nom, qualité", "resume": "une ou deux phrases",
  "themes": ["le thème cherché, puis 1 à 3 autres mots-clés"], "acces": "", "lien": "adresse directe de la page", "source": "recherche-themes",
  "prix": "phrase EXACTE de la page sur le prix ou la gratuité, ou vide", "gratuit": true | false | null,
  "jauge": "phrase EXACTE sur le nombre de places, ou vide", "visio": true | false | null, "visio_citation": "phrase EXACTE sur la diffusion à distance, ou vide",
  "texte_source": "le texte principal de la page de l'événement, recopié (au plus 6000 signes)",
  "verifie_le": "date du jour" } ] }`.
Les citations (prix, jauge, visio) sont recopiées mot pour mot : sans phrase explicite sur la page, laisse vide et mets null.
N'écris aucun autre fichier.
