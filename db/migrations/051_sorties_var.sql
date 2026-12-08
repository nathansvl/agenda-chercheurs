-- 051 (08/12/2026) : champs des sorties grand public (espace « var », étape V3 de grand-public/PLAN.md).
-- Colonnes ajoutées à app.evenements avec des valeurs par défaut neutres : chez les chercheurs, rien ne change (aucune
-- requête du site ni de la collecte des chercheurs ne les lit, et l'instantané ne les embarque pas).
--   familles      : codes des familles de sorties (src/data/espaces.json, var.familles), posés par règles à la collecte ;
--   enfants       : vrai si la source dit l'événement adapté aux enfants (jeune public, famille, âge) ; null si rien n'est dit ;
--   moment        : « journee » (début avant 18 h) ou « soir » (18 h et après), vide sans heure de début ;
--   week_end      : vrai si l'événement a lieu un samedi ou un dimanche (une de ses dates, ou une période qui en contient) ;
--   producteur    : producteur de la fiche à citer (DATAtourisme, Licence Ouverte Etalab 2.0 : hasBeenCreatedBy) ;
--   source_maj    : date de dernière mise à jour de la fiche chez la source (Licence Ouverte : à afficher avec le producteur) ;
--   trajet_min    : temps de trajet depuis le centre de l'espace (Hyères pour le Var), le plus court de la voiture et du
--                   train, calculé par collecte/var-trajets.ts avec les fonctions du tri (src/lib/lieux.ts, src/lib/tri.ts) ;
--   cle_externe   : identifiant de la fiche dans la base des offices (Apidae), commun à plusieurs sites : sert au dédoublonnage.
-- Rejouable.
alter table app.evenements add column if not exists familles text[] not null default '{}';
alter table app.evenements add column if not exists enfants boolean;
alter table app.evenements add column if not exists moment text not null default '';
alter table app.evenements add column if not exists week_end boolean;
alter table app.evenements add column if not exists producteur text not null default '';
alter table app.evenements add column if not exists source_maj date;
alter table app.evenements add column if not exists trajet_min smallint;
alter table app.evenements add column if not exists cle_externe text not null default '';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'evenements_moment') then
    alter table app.evenements add constraint evenements_moment check (moment in ('', 'journee', 'soir'));
  end if;
  -- Un événement d'un autre espace que les chercheurs porte le préfixe de son espace (« var-... ») : deux espaces ne
  -- se disputent jamais un identifiant (la clé primaire reste commune). NOT VALID : les lignes existantes ne sont pas relues.
  if not exists (select 1 from pg_constraint where conname = 'evenements_prefixe_espace') then
    alter table app.evenements add constraint evenements_prefixe_espace
      check (espace = 'chercheurs' or id like espace || '-%') not valid;
  end if;
end $$;

-- Dédoublonnage du Var par identifiant des offices (index partiel : rien ne grossit chez les chercheurs).
create index if not exists evenements_cle_externe on app.evenements (espace, cle_externe) where cle_externe <> '';
