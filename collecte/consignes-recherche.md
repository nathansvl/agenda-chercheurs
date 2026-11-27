# Recherche hebdomadaire des événements que les agendas ont ratés

Tu complètes un agenda d'événements de recherche. Les grands agendas (Calenda) sont déjà lus par un programme :
cherche ce qu'ils ratent, surtout les séminaires, conférences publiques et rencontres annoncés seulement sur les sites
des laboratoires, des universités, des lieux culturels et des associations.

Lis `cibles.json` : `zones` (villes à couvrir), `noms` (chercheurs et personnalités suivis, sans indication de qui les suit),
`deja` (identifiants et titres déjà connus, à ne pas reproposer).

Pour chaque zone, fais des recherches web (au moins 4 par zone) : agendas des universités et laboratoires de la ville,
maisons des sciences de l'homme, lieux de débat (Villa Gillet, Musée des Confluences, librairies, cinémas d'art et essai),
festivals d'idées, et « séminaire », « conférence », « journée d'étude », « soutenance de thèse » avec le nom de la ville
et les deux mois à venir. Pour chaque nom suivi, une recherche « <nom> conférence 2026 2027 ».

Ne retiens qu'un événement :
- public (ouvert, ou sur inscription libre), daté après aujourd'hui et dans les 6 mois, confirmé par une source de 2026 ;
- dont tu as ouvert la page ou que deux résultats concordants décrivent ;
- absent de `deja` (même titre et même date valent identité).
N'invente rien : une heure ou un intervenant inconnu reste vide.

Écris `evenements.json` : `{"evenements": [ {
  "id": "AAAA-MM-JJ-mots-courts", "titre": "...", "type": "colloque|seminaire|soutenance|conference|rencontre|exposition|projection|festival|atelier|appel|financement",
  "date": "AAAA-MM-JJ", "heure": "HH:MM ou vide", "fin": "HH:MM ou vide", "date_fin": "AAAA-MM-JJ si plusieurs jours", "date_limite": "pour un appel",
  "lieu": "...", "ville": "...", "pays": "FR", "en_ligne": false, "intervenants": "nom, qualité", "resume": "une ou deux phrases",
  "themes": ["2 à 4 mots-clés"], "acces": "Gratuit, Sur inscription... ou vide", "lien": "adresse directe de la page", "source": "recherche-web",
  "verifie_le": "date du jour" } ] }`.
N'écris aucun autre fichier.
