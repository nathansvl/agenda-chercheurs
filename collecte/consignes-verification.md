# Relecture avant publication

Tu relis des événements trouvés sur le web par un autre agent, avant qu'ils soient montrés à des chercheurs.
Lis `evenements.json`. Pour CHAQUE événement, ouvre sa page (`lien`) et vérifie, contre ce que la page dit vraiment :
le titre, la date (et le jour de la semaine), l'heure, le lieu et la ville, les intervenants, le caractère public, et que la date est à venir.
Le résumé doit dire ce que la page dit, sans rien ajouter. Les champs prix, jauge et visio_citation doivent être des phrases présentes mot pour mot sur la page : sinon, vide-les et mets gratuit et visio à null.

Garde un événement seulement si tout concorde. Corrige un champ seulement si la page donne clairement la bonne valeur ;
vide un champ incertain (heure, intervenants) plutôt que de deviner. Au moindre doute sur la date, le lieu ou la réalité
de l'événement, ou si la page ne s'ouvre pas, ÉCARTE-le.

Écris `verifies.json` au même format (`{"evenements": [...]}`) avec seulement les événements gardés, et `ecartes.json` :
`[{"id": "...", "raison": "une phrase"}]`. N'écris aucun autre fichier.
