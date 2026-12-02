-- 040 (02/12/2026, lot des micro-interactions choisi par Nathan) : trois ajouts, tous facultatifs pour le site en ligne
-- (une version qui ne les connaît pas les ignore).
--  1. app.gouts : les retours « Plus comme ça » (plus) et « Pas pour moi » (moins) donnés sur un événement. Ils sont
--     transmis à Opus au classement suivant, sous la forme d'une liste d'exemples aimés et refusés ajoutée à la consigne
--     (src/lib/classement.ts) ; le titre est gardé pour qu'un exemple survive à l'événement passé. « Pas pour moi » masque
--     aussi l'événement (app.avis, valeur pas_pour_moi), « Annuler » efface les deux.
--  2. app.profils.disposition : la disposition de l'agenda choisie par la personne (confortable par défaut, compacte,
--     planning par jour, grille de deux colonnes), retenue dans le compte et non seulement dans le navigateur.
--  3. app.profils.vu_agenda_le et vu_agenda_avant : dernière visite de l'agenda et visite d'avant, pour la pastille
--     « nouveau » (événement ajouté depuis la visite d'avant). Une visite commence après 30 min sans ouvrir l'agenda.
-- Ce qui part chez Anthropic : les titres des événements notés (fiches publiques), jamais le nom ni l'adresse.
-- Rejouable sans erreur. Retour arrière : `drop table app.gouts; alter table app.profils drop column disposition,
-- drop column vu_agenda_le, drop column vu_agenda_avant;`.
create table if not exists app.gouts (
  user_id       text not null,
  evenement_id  text not null,
  sens          text not null check (sens in ('plus', 'moins')),
  titre         text not null default '',
  le            timestamptz not null default now(),
  primary key (user_id, evenement_id)
);
create index if not exists gouts_user_le on app.gouts (user_id, le desc);
alter table app.gouts enable row level security;
alter table app.gouts force row level security;
drop policy if exists soi on app.gouts;
create policy soi on app.gouts for all to role_app using (user_id = app.moi()) with check (user_id = app.moi());
grant select, insert, update, delete on app.gouts to role_app;
-- La tâche de classement (envoi/classer.ts) lit les retours de chaque compte, comme les profils.
drop policy if exists envoi_lire on app.gouts;
create policy envoi_lire on app.gouts for select to role_envoi using (true);
grant select on app.gouts to role_envoi;

alter table app.profils add column if not exists disposition text not null default 'confortable';
alter table app.profils drop constraint if exists profils_disposition_check;
alter table app.profils add constraint profils_disposition_check check (disposition in ('confortable', 'compacte', 'planning', 'grille'));
alter table app.profils add column if not exists vu_agenda_le timestamptz;
alter table app.profils add column if not exists vu_agenda_avant timestamptz;
