-- 039 (02/12/2026, passe 7, P7-10) : ordre des enregistrements du profil. Chaque envoi (enregistrement automatique,
-- « Continuer », envoi à la sortie de la page) porte l'heure de sa saisie (_seq, en millisecondes) ; le serveur verrouille
-- la ligne du profil et n'écrit que si cet envoi est plus récent que le dernier appliqué. Un enregistrement lent parti avant
-- un autre ne peut plus réécrire par-dessus (personne suivie perdue, jour du mail revenu à lundi, trajet revenu à 2 h).
-- Rejouable. Retour arrière : la colonne peut rester (un envoi sans _seq s'écrit toujours).
alter table app.profils add column if not exists maj_seq bigint;
