-- 043 (07/12/2026, demande de Nathan : « qu'on ne soit aveugle sur rien ») : suivi d'usage de première main, santé
-- technique, ouvertures de mail globales, rapport quotidien, encart « complète ton profil ». Choix daté dans
-- ETAT-DE-L-ART.md (racine du projet), section « Suivi d'usage, santé technique et rapport quotidien ».
--  1. app.usage : journal d'événements. user_id rempli pour un compte connecté (intérêt légitime, amélioration du service),
--     vide pour un visiteur non connecté (aucun identifiant, compté en agrégé). Aucune IP, aucun navigateur, aucun cookie.
--     Conservation 13 mois (purge par la tâche du rapport quotidien, app.purger_usage).
--  2. app.profils.suivi_refuse : opposition (case des réglages). L'insertion vérifie elle-même ce refus : après refus,
--     plus rien n'est écrit pour ce compte, quel que soit le chemin (navigateur, serveur, tâche).
--  3. app.ouvertures_mail : nombre d'ouvertures par envoi groupé (« lot ») et par jour, SANS personne (décision de Nathan).
--  4. app.rapports : jours où le rapport quotidien est parti (un seul par jour, même si deux déclencheurs passent).
--  5. app.profils.encart_profil : l'encart « complète ton profil » fermé ou rempli ne revient jamais (retenu dans le compte).
--  6. role_suivi : rôle en lecture seule pour le rapport et la page /admin/usage (rien d'écrit, sauf la purge et app.rapports).
-- Rejouable. Retour arrière : `drop table app.usage, app.ouvertures_mail, app.rapports; alter table app.profils drop column
-- suivi_refuse, drop column encart_profil, drop column encart_profil_le;`.

create table if not exists app.usage (
  id        bigserial primary key,
  le        timestamptz not null default now(),
  user_id   text,
  type      text not null check (length(type) <= 40),
  cible     text not null default '' check (length(cible) <= 160),
  page      text not null default '' check (length(page) <= 200),
  valeur    jsonb,
  duree_ms  integer
);
create index if not exists usage_le on app.usage (le);
create index if not exists usage_user_le on app.usage (user_id, le) where user_id is not null;
create index if not exists usage_type_le on app.usage (type, le);

alter table app.profils add column if not exists suivi_refuse boolean not null default false;
alter table app.profils add column if not exists encart_profil text;
alter table app.profils drop constraint if exists profils_encart_profil_check;
alter table app.profils add constraint profils_encart_profil_check check (encart_profil is null or encart_profil in ('ferme', 'rempli'));
alter table app.profils add column if not exists encart_profil_le timestamptz;

alter table app.usage enable row level security;
alter table app.usage force row level security;
-- Le site écrit pour la personne connectée (ou sans personne) ; il ne lit que ses propres lignes (export, suppression).
drop policy if exists site_ecrire on app.usage;
create policy site_ecrire on app.usage for insert to role_app
  with check ((user_id is null or user_id = app.moi())
    and not coalesce((select p.suivi_refuse from app.profils p where p.user_id = app.usage.user_id), false));
drop policy if exists site_lire on app.usage;
create policy site_lire on app.usage for select to role_app using (user_id = app.moi());
drop policy if exists site_effacer on app.usage;
create policy site_effacer on app.usage for delete to role_app using (user_id = app.moi());
grant select, insert, delete on app.usage to role_app;
grant usage on sequence app.usage_id_seq to role_app;
-- Le mail de la semaine note ses échecs d'envoi (avec la même garde du refus).
drop policy if exists envoi_ecrire on app.usage;
create policy envoi_ecrire on app.usage for insert to role_envoi
  with check (not coalesce((select p.suivi_refuse from app.profils p where p.user_id = app.usage.user_id), false));
grant insert on app.usage to role_envoi;
grant usage on sequence app.usage_id_seq to role_envoi;

create table if not exists app.ouvertures_mail (
  lot   text not null check (length(lot) <= 40),
  jour  date not null default current_date,
  n     integer not null default 0,
  primary key (lot, jour)
);
-- Compteur sans personne : le site ne peut qu'ajouter 1 (fonction), jamais lire ni écrire autre chose.
create or replace function app.compter_ouverture(p_lot text) returns void
  language sql security definer set search_path = app, pg_temp as $$
  insert into app.ouvertures_mail (lot, jour, n) values (left(p_lot, 40), current_date, 1)
  on conflict (lot, jour) do update set n = app.ouvertures_mail.n + 1;
$$;
revoke all on function app.compter_ouverture(text) from public;
grant execute on function app.compter_ouverture(text) to role_app;

create table if not exists app.rapports (
  jour       date primary key,
  envoye_le  timestamptz not null default now(),
  resume     text not null default ''
);

-- Rôle de lecture du suivi (créé par db/migrer.mjs, comme les autres rôles).
do $$
declare t text;
begin
  foreach t in array array['usage', 'profils', 'envois', 'avis', 'gouts', 'mots_cles', 'personnes', 'retours', 'jetons_agenda',
    'signalements', 'classements', 'ponts_gardes', 'ouvertures_mail', 'rapports', 'evenements', 'depenses_ia']
  loop
    if exists (select 1 from information_schema.tables where table_schema = 'app' and table_name = t) then
      execute format('drop policy if exists suivi_lire on app.%I', t);
      execute format('create policy suivi_lire on app.%I for select to role_suivi using (true)', t);
      execute format('grant select on app.%I to role_suivi', t);
    end if;
  end loop;
end $$;
grant usage on schema app to role_suivi;
grant insert, update on app.rapports to role_suivi;
-- Purge des 13 mois : seule écriture permise au rôle sur le journal.
drop policy if exists suivi_purger on app.usage;
create policy suivi_purger on app.usage for delete to role_suivi using (le < now() - interval '13 months');
grant delete on app.usage to role_suivi;
-- Adresse et date d'inscription, sessions (dates seulement) : pour nommer les inscrits dans le rapport à Nathan.
do $$
begin
  execute 'grant usage on schema auth to role_suivi';
  execute 'grant select (id, email, "createdAt") on auth."user" to role_suivi';
  execute 'grant select ("userId", "createdAt", "updatedAt") on auth."session" to role_suivi';
exception when others then raise notice 'droits auth pour role_suivi : %', sqlerrm;
end $$;
