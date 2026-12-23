-- 067 (22/12/2026, décisions D2 et D4 de Nathan). Rejouable, n'efface rien (ajouts seulement, sans réécriture de table).
--
-- D2 : case « Sans TGV » dans les réglages du trajet. Les temps de trajet en TER et Intercités seuls (sans TGV INOUI, OUIGO,
-- ICE ni Lyria) sont une colonne de plus de app.temps_train, remplie par la tâche trains (collecte/temps_train.py), et non
-- une seconde table : trois entiers courts de plus tiennent presque dans le remplissage de la ligne (73 octets en moyenne,
-- table seule 230 Mo après chargement contre 233 Mo avant), quand une seconde table aurait coûté environ 440 Mo (441 Mo pour
-- temps_train, index compris, sur 667 Mo pour toute la base).
--   minutes_sans_tgv : minutes en TER et Intercités, null s'il n'y a pas de liaison en 12 h ou moins.
-- D4 : heure de fin et retour le soir même pour les lointains montrés d'office (src/lib/tri.ts, retourPossible).
--   retour, retour_sans_tgv : dernier départ de la gare « de » (minutes depuis minuit) qui arrive à la gare « a » avant
--   minuit, tous trains et sans TGV ; null s'il n'y en a pas.
-- profils.sans_tgv : la case, décochée par défaut.
-- Avant le premier passage de la tâche trains, les nouvelles colonnes sont vides : le site retombe sur les temps tous
-- trains et sur la règle simple du retour (fin + trajet avant minuit).
-- Retour arrière : alter table app.temps_train drop column minutes_sans_tgv, drop column retour, drop column retour_sans_tgv;
--                  alter table app.profils drop column sans_tgv;
alter table app.temps_train add column if not exists minutes_sans_tgv smallint;
alter table app.temps_train add column if not exists retour smallint;
alter table app.temps_train add column if not exists retour_sans_tgv smallint;
alter table app.profils add column if not exists sans_tgv boolean not null default false;
