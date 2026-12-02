-- 039 (02/12/2026, passe 7, P7-10) : ordre des enregistrements du profil. Chaque envoi (enregistrement automatique,
-- « Continuer », envoi à la sortie de la page) porte l'heure de sa saisie (_seq, en millisecondes). Le serveur verrouille
-- la ligne du profil et n'écrit que si cet envoi est plus récent que le dernier appliqué POUR LE MÊME FORMULAIRE (clé :
-- la liste des champs envoyés ; deux rubriques différentes des réglages ne se bloquent pas l'une l'autre). Un
-- enregistrement lent parti avant un autre ne peut plus réécrire par-dessus (personne suivie perdue, trajet revenu à 2 h).
-- Rejouable. Retour arrière : la colonne peut rester (un envoi sans _seq s'écrit toujours).
alter table app.profils add column if not exists maj_seqs jsonb not null default '{}'::jsonb;
alter table app.profils drop column if exists maj_seq;
