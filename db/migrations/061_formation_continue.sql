-- 061 (14/12/2026, idée de retour du responsable du Portail universitaire du droit) : APPLIQUÉE le 14/12/2026.
-- Rejouable, n'efface rien (ajout de colonne seulement, « if not exists »).
--
-- La source dit qu'un événement est ouvert ou validé au titre de la formation continue (univ-droit l'affiche par une
-- pastille « Formation continue » sur ses notices). Fait relevé à la collecte, jamais déduit ni rédigé par un modèle :
--   true  : la source le dit ;
--   null  : la source ne dit rien (valeur par défaut, aucune ligne existante n'est touchée).
-- Aucun « false » n'est écrit : l'absence de mention ne prouve pas que l'événement n'est pas validé.
--
-- Avant la migration, rien ne casse : collecte/importer-json.mjs n'écrit la colonne que si elle existe, et
-- src/lib/tri.ts (chargerEvenements) ne la lit que si elle existe. Après la migration, la mention arrive avec la collecte
-- suivante d'univ-droit (fiches nouvelles) ; les fiches déjà connues la reçoivent quand elles sont relues.

alter table app.evenements add column if not exists formation_continue boolean;  -- null : la source n'en dit rien
