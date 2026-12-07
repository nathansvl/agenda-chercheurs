-- 07/12/2026 : décision de Nathan (QCM) : présélection d'Opus portée de 300 à 600 candidats (src/lib/classement.ts,
-- PRESELECTION_MAX) et jugements de pertinence à 250 candidats par sujet (collecte/juger.ts). Mesures : travail/rappel/,
-- ETAT-DE-L-ART.md « Rappel de la présélection ».
--  1. app.classement_enregistrer refusait plus de 400 « vus » (événements montrés à Opus) : borne portée à 800.
--  2. app.classement_reserver arrêtait le classement direct à 9,7 $ du poste classement et 99,7 $ au total : un classement
--     à 600 coûte environ 0,46 $ (0,27 à 300), seuils ramenés à 9,5 et 99,5 pour ne pas dépasser les plafonds.
--  3. app.jugements_lots : lots de jugements envoyés à l'API Message Batches (moitié prix), relevés au passage suivant.
--     Ne contient que des textes de sujets et des identifiants d'événements (rien de personnel), vidé une fois relevé.
-- Les deux fonctions sont réécrites à partir de leur définition actuelle (comme 044) : seuls les seuils changent.
do $$
declare def text;
begin
  select pg_get_functiondef('app.classement_enregistrer(text, text, jsonb, jsonb, numeric)'::regprocedure) into def;
  if position('jsonb_array_length(p_vus) > 400' in def) > 0 then
    execute replace(def, 'jsonb_array_length(p_vus) > 400', 'jsonb_array_length(p_vus) > 800');
  elsif position('jsonb_array_length(p_vus) > 800' in def) = 0 then
    raise exception 'classement_enregistrer : borne des vus introuvable';
  end if;
  select pg_get_functiondef('app.classement_reserver(text, boolean)'::regprocedure) into def;
  if position('total >= 99.7 or classement >= 9.7' in def) > 0 then
    execute replace(def, 'total >= 99.7 or classement >= 9.7', 'total >= 99.5 or classement >= 9.5');
  elsif position('total >= 99.5 or classement >= 9.5' in def) = 0 then
    raise exception 'classement_reserver : seuils introuvables';
  end if;
end $$;

create table if not exists app.jugements_lots (
  lot_id text primary key,
  modele text not null,
  -- { "<custom_id>": { "cle": "<clé de jugement>", "ids": ["<événement>", ...] } }
  demandes jsonb not null,
  paires int not null,
  statut text not null default 'en_cours' check (statut in ('en_cours', 'releve', 'abandonne')),
  cree_le timestamptz not null default now(),
  releve_le timestamptz,
  cout_usd numeric
);
alter table app.jugements_lots enable row level security;
drop policy if exists collecte_tout on app.jugements_lots;
create policy collecte_tout on app.jugements_lots for all to role_collecte using (true) with check (true);
grant select, insert, update, delete on app.jugements_lots to role_collecte;
