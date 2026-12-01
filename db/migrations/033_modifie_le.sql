-- 033 (01/12/2026) : transfert réseau. Neon (offre gratuite, 5 Go par mois) a prévenu à 84 % le 1er décembre : le site
-- relisait les 8 400 événements à venir (environ 8 à 10 Mo) toutes les 2 minutes sur chaque instance. Une date de dernière
-- modification par événement permet de ne relire que ce qui a changé. Rejouable sans erreur ni perte.
-- Retour arrière sûr : `drop trigger evenements_modifie_le on app.evenements; drop function app.marquer_modifie_le();
-- alter table app.evenements drop column modifie_le;` (le site retombe alors sur la relecture complète).
alter table app.evenements add column if not exists modifie_le timestamptz not null default now();
create index if not exists evenements_modifie_le on app.evenements (modifie_le);

create or replace function app.marquer_modifie_le() returns trigger language plpgsql as $$
begin
  new.modifie_le := now();
  return new;
end $$;

drop trigger if exists evenements_modifie_le on app.evenements;
create trigger evenements_modifie_le before insert or update on app.evenements
  for each row execute function app.marquer_modifie_le();
