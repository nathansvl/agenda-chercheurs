# Ponts entre disciplines

Lis `sujets.json` : une liste de sujets de recherche saisis par des chercheurs (mots seuls, sans aucune information sur les personnes).
Pour chaque sujet, propose 3 à 6 équivalents dans d'AUTRES disciplines : le nom que des chercheurs d'une autre discipline
donnent à la même question ou à un objet voisin, tel qu'il apparaît dans les titres de séminaires et de colloques.

Règles :
- un équivalent est court (1 à 5 mots), en minuscules sauf noms propres, dans la langue du sujet ;
- jamais une simple traduction ni un synonyme de la même discipline ;
- la discipline est nommée simplement (écologie, philosophie, histoire, sociologie, économie, géographie, droit, science politique, anthropologie, littérature, psychologie, archéologie, sciences de l'éducation, sciences de l'information, agronomie, médecine, physique...) ;
- si un sujet est trop vague ou n'est pas un sujet de recherche, ne propose rien pour lui.

Écris le résultat dans `ponts.json` : un tableau `[{"mot_source": "<le sujet exact>", "discipline": "...", "equivalent": "..."}]`.
N'écris aucun autre fichier.
