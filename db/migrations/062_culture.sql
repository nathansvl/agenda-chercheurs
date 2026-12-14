-- 062 (15/12/2026, cinéma, théâtre, expositions : décision « tout ajouter » du repérage cadrage/culture-reperage).
-- Rejouable, n'efface rien (ajout de colonne et d'index seulement, « if not exists »).
--
-- « oeuvre » relie les événements d'une même œuvre : le même film dans plusieurs salles (« film:<titre> »), une exposition
-- (« expo:<titre>:<source> »), un spectacle (« scene:<titre> »), un ciné-débat (« debat:<source>:<id>:<jour> », jugé seul).
--   null : événement ordinaire (séminaire, colloque, conférence d'un musée...), rien ne change pour lui.
-- Sert à juger une seule fois chaque œuvre (collecte/juger.ts, collecte/var-juger.ts : le jugement d'un événement est
-- recopié sur les autres événements de la même œuvre) et à ranger les œuvres dans la rubrique « À voir aussi » de l'agenda
-- des chercheurs (src/lib/tri.ts, rubriquesListe).
-- Le synopsis d'une œuvre reste dans texte_source (012 : jamais affiché, jamais dans l'instantané public).
--
-- Avant la migration, rien ne casse : les imports n'écrivent la colonne que si elle existe, chargerEvenements ne la lit que
-- si elle existe.

alter table app.evenements add column if not exists oeuvre text;
create index if not exists evenements_oeuvre on app.evenements (oeuvre) where oeuvre is not null;
