-- 052 (09/12/2026) : réservation des sorties grand public (espace « var »). À APPLIQUER par Nathan ; rien ne casse avant :
-- collecte/var-importer.mjs n'écrit ces colonnes que si elles existent, et l'instantané du Var garde en attendant la
-- réservation dans son champ « sorties » (fichier var-extras.json écrit par l'importeur, collecte/instantane.ts).
--   reservation       : « reservation » (la source dit : sur réservation, sur inscription, billetterie, contact de
--                       réservation), « libre » (la source dit : entrée libre, accès libre, sans réservation), ou vide
--                       quand la source ne dit rien. Jamais deviné (collecte/var_fiches.py, reservation_de) ;
--   reservation_lien  : adresse de réservation ou de billetterie donnée par la source (http ou https) ;
--   reservation_tel   : téléphone de réservation donné par la source, écrit « 04 94 00 00 00 ».
-- Valeurs par défaut neutres : chez les chercheurs, rien ne change (aucune requête des chercheurs ne lit ces colonnes).
-- Rejouable.
alter table app.evenements add column if not exists reservation text not null default '';
alter table app.evenements add column if not exists reservation_lien text not null default '';
alter table app.evenements add column if not exists reservation_tel text not null default '';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'evenements_reservation') then
    alter table app.evenements add constraint evenements_reservation check (reservation in ('', 'reservation', 'libre'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'evenements_reservation_lien') then
    alter table app.evenements add constraint evenements_reservation_lien check (reservation_lien = '' or reservation_lien ~* '^https?://');
  end if;
end $$;
