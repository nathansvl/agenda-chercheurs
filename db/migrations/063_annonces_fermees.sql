-- 063 (14/12/2026, APPLIQUÉE le 14/12/2026 ; défaut signalé par une utilisatrice : une soutenance sans lieu ni résumé, dont le lien menait à la page
-- d'une liste de diffusion aux archives réservées aux abonnés). Rejouable, n'efface rien (ajout de colonnes seulement).
--
-- Un événement annoncé par une source fermée (liste de diffusion, site réservé aux membres) porte le nom de cette source et
-- l'adresse où s'y inscrire. La fiche affiche alors le contenu de l'annonce (lieu, horaires, intervenants, résumé), la
-- mention « Annoncé sur la liste ... » et un bouton secondaire « S'inscrire à la liste ... » ; le lien de l'événement
-- (colonne lien) n'est jamais une page fermée : c'est une page publique trouvée, ou rien.
--   annonce_par          : nom de la liste ou du site (« ASES »), vide pour une source ouverte ;
--   annonce_genre        : 'liste' (s'inscrire à une liste) ou 'compte' (créer un compte sur un site) ;
--   annonce_inscription  : page d'inscription publique de la liste ou du site.
-- Avant la migration, rien ne casse : le site et l'import ne lisent et n'écrivent ces colonnes que si elles existent.
alter table app.evenements add column if not exists annonce_par text not null default '';
alter table app.evenements add column if not exists annonce_genre text not null default '';
alter table app.evenements add column if not exists annonce_inscription text not null default '';
