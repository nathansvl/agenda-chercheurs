-- 002 : droits et règles par ligne. Les rôles role_auth, role_app, role_collecte existent (créés par migrer.mjs).

revoke all on schema app, auth from public;
revoke all on all tables in schema app from public;

-- role_auth : uniquement le schéma auth (Better Auth)
grant usage, create on schema auth to role_auth;
grant select, insert, update, delete on all tables in schema auth to role_auth;
alter default privileges in schema auth grant select, insert, update, delete on tables to role_auth;
alter role role_auth set search_path = auth;

-- role_app : lit les événements et les ponts, gère les données de la personne connectée
grant usage on schema app to role_app;
grant select on app.evenements, app.ponts to role_app;
grant update (gardes) on app.ponts to role_app;
grant select, insert, update, delete on app.profils, app.mots_cles, app.ponts_gardes, app.personnes, app.avis, app.jetons_agenda to role_app;
grant select, insert on app.retours, app.signalements to role_app;
grant select on app.envois to role_app;
grant usage on all sequences in schema app to role_app;
alter role role_app set search_path = app, public;

-- role_collecte : écrit les événements et les ponts, ne voit AUCUNE donnée personnelle
grant usage on schema app to role_collecte;
grant select, insert, update on app.evenements, app.ponts to role_collecte;
grant usage on sequence app.ponts_id_seq to role_collecte;
alter role role_collecte set search_path = app, public;

-- Règles par ligne : une personne ne voit que ses lignes.
-- app.user_id est posé par l'application dans chaque transaction (set_config(..., true)).
create or replace function app.moi() returns text
  language sql stable
  as $$ select nullif(current_setting('app.user_id', true), '') $$;

do $$
declare t text;
begin
  foreach t in array array['profils','mots_cles','ponts_gardes','personnes','avis','jetons_agenda','envois'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format('drop policy if exists soi on app.%I', t);
    execute format('create policy soi on app.%I for all to role_app using (user_id = app.moi()) with check (user_id = app.moi())', t);
  end loop;
end $$;

-- Retours et signalements : on insère les siens, on ne relit que les siens.
alter table app.retours enable row level security;
alter table app.retours force row level security;
drop policy if exists soi_lire on app.retours;
drop policy if exists soi_ecrire on app.retours;
create policy soi_lire on app.retours for select to role_app using (user_id = app.moi());
create policy soi_ecrire on app.retours for insert to role_app with check (user_id is null or user_id = app.moi());

alter table app.signalements enable row level security;
alter table app.signalements force row level security;
drop policy if exists soi_lire on app.signalements;
drop policy if exists soi_ecrire on app.signalements;
create policy soi_lire on app.signalements for select to role_app using (user_id = app.moi());
create policy soi_ecrire on app.signalements for insert to role_app with check (user_id is null or user_id = app.moi());

-- Les événements et les ponts sont communs : pas de règle par ligne, droits ci-dessus.
grant execute on function app.moi() to role_app;
grant usage on schema public to role_app, role_collecte;
grant execute on function public.unaccent_immutable(text) to role_app, role_collecte;
grant execute on function app.texte_recherche(text,text,text,text[]) to role_app, role_collecte;
