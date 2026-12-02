-- 038 (02/12/2026, passe 7 à l'aveugle, P7-01) : classement par profil fait par le site lui-même, dès la fin de l'accueil
-- et après chaque changement de profil, au lieu d'attendre la tâche toutes les 30 min (envoi/classer.ts reste le filet).
-- Le site travaille avec role_app, qui ne pouvait que lire sa ligne de app.classements. Il passe par trois fonctions
-- bornées (security definer), jamais par une écriture directe :
--  - app.classement_reserver(empreinte, paye) : une seule demande à la fois par compte (4 min au plus), 12 par jour au
--    plus, et pour un appel payé (paye = true), le plafond du mois (poste « classement-profil », 10 $, dans les 60 $
--    communs ; même règle que collecte/budget.mjs) ; renvoie 'ok', 'deja', 'limite' ou 'budget' ;
--  - app.classement_enregistrer(...) : écrit le classement du compte connecté (20 choix, plus 20 anciens choix gardés, et
--    400 vus au plus), note la
--    dépense (1 $ au plus par appel) et clôt la demande ;
--  - app.classement_echec(cout) : clôt la demande sans écrire de classement (la dépense d'un appel illisible est notée).
-- Rien d'autre de personnel : la demande ne garde que l'empreinte du profil, son état et sa date.
-- Rejouable sans erreur. Retour arrière : `drop table app.classements_demandes cascade;` puis les trois fonctions, ou,
-- sans rien effacer, CLASSEMENT_DIRECT=off sur Vercel (la tâche reprend seule).
create table if not exists app.classements_demandes (
  user_id    text primary key,
  empreinte  text not null,
  etat       text not null default 'en_cours' check (etat in ('en_cours', 'fait', 'echec')),
  demande_le timestamptz not null default now(),
  fini_le    timestamptz,
  jour       date not null default current_date,
  n_jour     integer not null default 0
);
alter table app.classements_demandes enable row level security;
alter table app.classements_demandes force row level security;
drop policy if exists soi on app.classements_demandes;
create policy soi on app.classements_demandes for select to role_app using (user_id = app.moi());
grant select on app.classements_demandes to role_app;
drop policy if exists envoi_tout on app.classements_demandes;
create policy envoi_tout on app.classements_demandes for all to role_envoi using (true) with check (true);
grant select, insert, update, delete on app.classements_demandes to role_envoi;
-- Suppression du compte : la ligne part avec lui (src/pages/api/supprimer.ts efface aussi app.classements).
drop policy if exists soi_effacer on app.classements_demandes;
create policy soi_effacer on app.classements_demandes for delete to role_app using (user_id = app.moi());
grant delete on app.classements_demandes to role_app;

create or replace function app.classement_reserver(p_empreinte text, p_paye boolean) returns text
  language plpgsql volatile security definer set search_path = app, public as $$
declare
  moi text := app.moi();
  d app.classements_demandes;
  total numeric; classement numeric;
begin
  if moi is null or moi = '' then return 'refus'; end if;
  select * into d from app.classements_demandes where user_id = moi for update;
  if found and d.etat = 'en_cours' and d.demande_le > now() - interval '4 minutes' then return 'deja'; end if;
  if found and d.jour = current_date and d.n_jour >= 12 then return 'limite'; end if;
  if p_paye then
    select coalesce(sum(cout_usd), 0), coalesce(sum(cout_usd) filter (where poste like 'classement%'), 0) into total, classement
      from app.depenses_ia where le >= date_trunc('month', now());
    if total >= 59.7 or classement >= 9.7 then return 'budget'; end if;
  end if;
  insert into app.classements_demandes (user_id, empreinte, etat, demande_le, fini_le, jour, n_jour)
    values (moi, p_empreinte, 'en_cours', now(), null, current_date, 1)
    on conflict (user_id) do update set empreinte = excluded.empreinte, etat = 'en_cours', demande_le = now(), fini_le = null,
      n_jour = case when app.classements_demandes.jour = current_date then app.classements_demandes.n_jour + 1 else 1 end, jour = current_date;
  return 'ok';
end $$;

create or replace function app.classement_enregistrer(p_empreinte text, p_modele text, p_items jsonb, p_vus jsonb, p_cout numeric) returns void
  language plpgsql volatile security definer set search_path = app, public as $$
declare moi text := app.moi();
begin
  if moi is null or moi = '' then raise exception 'compte inconnu'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 40 or jsonb_typeof(p_vus) <> 'array' or jsonb_array_length(p_vus) > 400 then
    raise exception 'classement hors bornes';
  end if;
  insert into app.classements (user_id, cree_le, empreinte, modele, items, vus, cout_usd)
    values (moi, now(), left(p_empreinte, 40), left(p_modele, 60), p_items, p_vus, least(greatest(coalesce(p_cout, 0), 0), 1))
    on conflict (user_id) do update set cree_le = now(), empreinte = excluded.empreinte, modele = excluded.modele, items = excluded.items,
      vus = excluded.vus, cout_usd = excluded.cout_usd;
  if coalesce(p_cout, 0) > 0 then insert into app.depenses_ia (poste, cout_usd) values ('classement-profil', least(p_cout, 1)); end if;
  update app.classements_demandes set etat = 'fait', fini_le = now() where user_id = moi;
end $$;

create or replace function app.classement_echec(p_cout numeric default 0) returns void
  language plpgsql volatile security definer set search_path = app, public as $$
begin
  if coalesce(p_cout, 0) > 0 then insert into app.depenses_ia (poste, cout_usd) values ('classement-profil', least(p_cout, 1)); end if;
  update app.classements_demandes set etat = 'echec', fini_le = now() where user_id = app.moi();
end $$;

revoke all on function app.classement_reserver(text, boolean), app.classement_enregistrer(text, text, jsonb, jsonb, numeric), app.classement_echec(numeric) from public;
grant execute on function app.classement_reserver(text, boolean), app.classement_enregistrer(text, text, jsonb, jsonb, numeric), app.classement_echec(numeric) to role_app;
