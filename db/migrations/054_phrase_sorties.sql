-- 054 (10/12/2026) : phrase de présentation des sorties grand public (espace « var »). À APPLIQUER par Nathan ; rien ne casse
-- avant : collecte/var-importer.mjs n'écrit ces colonnes que si elles existent, et l'instantané du Var garde en attendant la
-- phrase dans son champ « sorties » (fichier var-extras.json écrit par l'importeur, collecte/instantane.ts).
--   phrase          : une phrase (160 signes au plus) qui dit ce qu'est la sortie ;
--   phrase_origine  : « source » (première phrase informative du texte de l'organisateur, collecte/var_fiches.py,
--                     phrase_source), « modele » (rédigée par Haiku 5.5 d'après la page seule, puis contrôlée : chaque nom
--                     propre, nombre et mot rare doit être dans la page ; collecte/var-phrases.ts), ou vide.
-- Pourquoi pas la colonne resume : resume garde le texte de la source (300 signes, ou rien pour une source sous licence
-- fermée) ; la phrase d'un modèle n'est pas un texte de la source et doit rester reconnaissable comme telle.
-- Valeurs par défaut neutres : chez les chercheurs, rien ne change (aucune requête des chercheurs ne lit ces colonnes).
-- Rejouable.
alter table app.evenements add column if not exists phrase text not null default '';
alter table app.evenements add column if not exists phrase_origine text not null default '';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'evenements_phrase_origine') then
    alter table app.evenements add constraint evenements_phrase_origine check (phrase_origine in ('', 'source', 'modele'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'evenements_phrase_longueur') then
    alter table app.evenements add constraint evenements_phrase_longueur check (char_length(phrase) <= 200 and (phrase = '') = (phrase_origine = ''));
  end if;
end $$;
