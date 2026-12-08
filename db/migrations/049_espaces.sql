-- 049 (08/12/2026) : espaces. Un même site et une même base servent plusieurs publics : « chercheurs » (auxaguets.org) et,
-- d'abord, « var » (var.auxaguets.org, version grand public du Var, grand-public/PLAN.md). Choix dans ETAT-DE-L-ART.md,
-- « Plusieurs espaces dans une seule appli » : une colonne `espace` et des règles par ligne, plutôt qu'un schéma ou une
-- base par espace.
--
-- Principe : l'espace courant est un réglage de la transaction ou de la session, `app.espace`, posé par le site d'après le
-- nom d'hôte (src/lib/espace.ts, commeUtilisateur) et par les tâches d'après la variable ESPACE. Absent, il vaut
-- 'chercheurs' : tout ce qui ne le pose pas (collecte, mail de la semaine, scripts) garde exactement son comportement.
-- Chaque colonne `espace` prend par défaut l'espace courant, et les règles par ligne ne montrent que l'espace courant :
-- un événement du Var n'apparaît jamais chez les chercheurs, un profil d'un espace n'est jamais lu depuis l'autre.
--
-- Compatible avec le code d'avant (déployé pendant l'application) : les clés primaires restent celles d'avant ; un index
-- unique (user_id, espace) est ajouté à côté. La migration 050, appliquée APRÈS le déploiement du code qui écrit
-- « on conflict (user_id, espace) », remplace les clés pour qu'une même personne puisse avoir un profil par espace.
-- Rejouable.

-- ---------- Espaces et espace courant ----------
create table if not exists app.espaces (
  espace          text primary key check (espace ~ '^[a-z][a-z0-9-]{1,30}$'),
  nom             text not null,
  -- Plafond IA mensuel propre à l'espace. null pour « chercheurs », dont le plafond commun reste app.plafond_ia_total().
  plafond_ia_usd  numeric check (plafond_ia_usd is null or plafond_ia_usd >= 0),
  cree_le         timestamptz not null default now()
);
insert into app.espaces (espace, nom, plafond_ia_usd) values ('chercheurs', 'Aux aguets', null), ('var', 'Aux aguets Var', 10)
  on conflict (espace) do nothing;

create or replace function app.espace() returns text
  language sql stable parallel safe
  as $$ select coalesce(nullif(current_setting('app.espace', true), ''), 'chercheurs') $$;

-- Plafond IA mensuel d'un espace : 100 $ communs pour les chercheurs (044, 048, inchangé), le plafond propre sinon (10 $
-- pour le Var, décision de Nathan du 08/12/2026). Un espace inconnu n'a rien.
create or replace function app.plafond_ia_espace(p_espace text) returns numeric
  language sql stable security definer set search_path = app, public
  as $$ select case when p_espace = 'chercheurs' then app.plafond_ia_total()
                    else coalesce((select plafond_ia_usd from app.espaces where espace = p_espace), 0) end $$;

-- Poste de dépense d'un espace : inchangé chez les chercheurs, « tous-<espace>-<poste> » ailleurs (famille « tous-* »).
create or replace function app.poste_espace(p_poste text) returns text
  language sql stable
  as $$ select case when app.espace() = 'chercheurs' then p_poste else 'tous-' || app.espace() || '-' || p_poste end $$;

grant select on app.espaces to role_app, role_collecte, role_envoi, role_suivi;
grant execute on function app.espace(), app.plafond_ia_espace(text), app.poste_espace(text) to role_app, role_collecte, role_envoi, role_suivi;

-- ---------- Colonnes ----------
-- Ajoutée avec la constante 'chercheurs' (pas de réécriture de table), puis le défaut devient l'espace courant.
do $$
declare t text;
begin
  foreach t in array array['sources','evenements','profils','mots_cles','personnes','ponts_gardes','avis','gouts','jetons_agenda',
                           'envois','classements','classements_demandes','depenses_ia','usage','retours','signalements'] loop
    if not exists (select 1 from information_schema.columns where table_schema = 'app' and table_name = t and column_name = 'espace') then
      execute format('alter table app.%I add column espace text not null default %L references app.espaces(espace)', t, 'chercheurs');
    end if;
    execute format('alter table app.%I alter column espace set default app.espace()', t);
  end loop;
end $$;

-- Index uniques par espace, à côté des clés d'avant (050 les remplace).
create unique index if not exists profils_user_espace on app.profils (user_id, espace);
create unique index if not exists jetons_agenda_user_espace on app.jetons_agenda (user_id, espace);
create unique index if not exists classements_user_espace on app.classements (user_id, espace);
create unique index if not exists classements_demandes_user_espace on app.classements_demandes (user_id, espace);
create unique index if not exists envois_user_espace_semaine on app.envois (user_id, espace, semaine);
create unique index if not exists ponts_gardes_user_espace_pont on app.ponts_gardes (user_id, espace, pont_id);
create unique index if not exists mots_cles_user_espace_mot on app.mots_cles (user_id, espace, mot, liste);
create unique index if not exists personnes_user_espace_nom on app.personnes (user_id, espace, nom, sens);
-- Les espaces autres que « chercheurs » sont rares : index partiel, rien ne grossit pour les 14 000 événements actuels.
create index if not exists evenements_hors_chercheurs on app.evenements (espace, date_debut) where espace <> 'chercheurs';

-- Une dépense d'un autre espace porte un poste « tous-* », et seulement elle : deux budgets jamais mêlés.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'depenses_ia_poste_espace') then
    alter table app.depenses_ia add constraint depenses_ia_poste_espace check ((espace = 'chercheurs') = (poste not like 'tous-%'));
  end if;
end $$;

-- ---------- Règles par ligne ----------
-- Données de la personne connectée : ses lignes, dans l'espace courant.
do $$
declare t text;
begin
  foreach t in array array['profils','mots_cles','ponts_gardes','personnes','avis','gouts','jetons_agenda','envois'] loop
    execute format('drop policy if exists soi on app.%I', t);
    execute format('create policy soi on app.%I for all to role_app using (user_id = app.moi() and espace = app.espace()) with check (user_id = app.moi() and espace = app.espace())', t);
  end loop;
  foreach t in array array['classements','classements_demandes'] loop
    execute format('drop policy if exists soi on app.%I', t);
    execute format('create policy soi on app.%I for select to role_app using (user_id = app.moi() and espace = app.espace())', t);
    execute format('drop policy if exists soi_effacer on app.%I', t);
    execute format('create policy soi_effacer on app.%I for delete to role_app using (user_id = app.moi() and espace = app.espace())', t);
    execute format('drop policy if exists envoi_tout on app.%I', t);
    execute format('create policy envoi_tout on app.%I for all to role_envoi using (espace = app.espace()) with check (espace = app.espace())', t);
  end loop;
  -- Mail de la semaine et classement (role_envoi) : tous les comptes, mais d'un seul espace, celui de la tâche (ESPACE).
  foreach t in array array['profils','mots_cles','personnes','ponts_gardes','avis','gouts'] loop
    execute format('drop policy if exists envoi_lire on app.%I', t);
    execute format('create policy envoi_lire on app.%I for select to role_envoi using (espace = app.espace())', t);
  end loop;
end $$;
drop policy if exists envoi_lire on app.envois;
drop policy if exists envoi_ecrire on app.envois;
drop policy if exists envoi_maj on app.envois;
drop policy if exists envoi_effacer on app.envois;
create policy envoi_lire on app.envois for select to role_envoi using (espace = app.espace());
create policy envoi_ecrire on app.envois for insert to role_envoi with check (espace = app.espace());
create policy envoi_maj on app.envois for update to role_envoi using (espace = app.espace()) with check (espace = app.espace());
create policy envoi_effacer on app.envois for delete to role_envoi using (espace = app.espace());

-- Journal d'usage : l'opposition au suivi vaut pour la personne, quel que soit l'espace (exists : une ligne par espace).
drop policy if exists site_ecrire on app.usage;
create policy site_ecrire on app.usage for insert to role_app with check ((user_id is null or user_id = app.moi())
  and not exists (select 1 from app.profils p where p.user_id = usage.user_id and p.suivi_refuse));
drop policy if exists envoi_ecrire on app.usage;
create policy envoi_ecrire on app.usage for insert to role_envoi with check (not exists (select 1 from app.profils p where p.user_id = usage.user_id and p.suivi_refuse));

-- Questions, remarques et signalements : chacun relit les siens, dans l'espace où il les a écrits.
drop policy if exists soi_lire on app.retours;
create policy soi_lire on app.retours for select to role_app using (user_id = app.moi() and espace = app.espace());
drop policy if exists soi_retirer on app.retours;
create policy soi_retirer on app.retours for delete to role_app using (user_id = app.moi() and espace = app.espace() and reponse = '');
drop policy if exists soi_lire on app.signalements;
create policy soi_lire on app.signalements for select to role_app using (user_id = app.moi() and espace = app.espace());

-- Événements et sources : communs à tous dans un espace, cloisonnés entre espaces. Le propriétaire de la base n'est pas
-- concerné (règles non forcées). La collecte ne voit et n'écrit que l'espace de sa tâche (ESPACE, 'chercheurs' sinon).
alter table app.evenements enable row level security;
drop policy if exists app_lire on app.evenements;
create policy app_lire on app.evenements for select to role_app using (espace = app.espace());
drop policy if exists envoi_lire on app.evenements;
create policy envoi_lire on app.evenements for select to role_envoi using (espace = app.espace());
drop policy if exists collecte_tout on app.evenements;
create policy collecte_tout on app.evenements for all to role_collecte using (espace = app.espace()) with check (espace = app.espace());
-- suivi_lire (role_suivi, rapport du matin) existe déjà : il voit tout.

alter table app.sources enable row level security;
drop policy if exists collecte_tout on app.sources;
create policy collecte_tout on app.sources for all to role_collecte using (espace = app.espace()) with check (espace = app.espace());

-- Page /sources (vue lue par le site) : seulement les sources de l'espace courant.
create or replace view app.sources_publiques as
  select nom, url, zone, decouverte_par, lue_le from app.sources where actif and espace = app.espace();

-- ---------- Fonctions ----------
-- Budget du site (traduction des sujets) : dépense et plafond de l'espace courant.
create or replace function app.budget_site_ok() returns boolean
  language sql stable security definer set search_path = app, public
  as $$ select coalesce(sum(cout_usd), 0) < app.plafond_ia_espace(app.espace()) from app.depenses_ia
        where le >= date_trunc('month', now()) and espace = app.espace() $$;

create or replace function app.noter_depense_site(cout numeric) returns void
  language sql security definer set search_path = app, public
  as $$ insert into app.depenses_ia (poste, cout_usd, espace) select app.poste_espace('site-sujets'), least(greatest(cout, 0), 0.5), app.espace() where cout > 0 $$;

-- Inscrits réels actifs (048) : ceux des chercheurs seulement, le plafond du classement leur appartient.
create or replace function app.inscrits_reels_actifs() returns integer
language sql stable security definer set search_path = app, public as $$
  select count(*)::int from auth."user" u join app.profils p on p.user_id = u.id
  where p.espace = 'chercheurs' and not app.est_compte_test(u.email) and p.onboarding_fini
    and (exists (select 1 from app.mots_cles m where m.user_id = u.id and m.espace = p.espace and m.liste = 'privilegier')
      or exists (select 1 from app.personnes n where n.user_id = u.id and n.espace = p.espace and n.sens = 'suivre'))
    and (p.recevoir_mail or p.vu_agenda_le >= now() - interval '60 days')
$$;

-- Classement direct par le site (038, 047, 048) : chez les chercheurs, seuils inchangés ; ailleurs, 95 % du plafond propre.
create or replace function app.classement_reserver(p_empreinte text, p_paye boolean) returns text
language plpgsql security definer set search_path = app, public as $$
declare
  moi text := app.moi();
  esp text := app.espace();
  d app.classements_demandes;
  total numeric; classement numeric;
begin
  if moi is null or moi = '' then return 'refus'; end if;
  select * into d from app.classements_demandes where user_id = moi and espace = esp for update;
  if found and d.etat = 'en_cours' and d.demande_le > now() - interval '4 minutes' then return 'deja'; end if;
  if found and d.jour = current_date and d.n_jour >= 12 then return 'limite'; end if;
  if p_paye then
    select coalesce(sum(cout_usd), 0), coalesce(sum(cout_usd) filter (where poste like 'classement%'), 0) into total, classement
      from app.depenses_ia where le >= date_trunc('month', now()) and espace = esp;
    if esp = 'chercheurs' then
      if total >= 0.995 * app.plafond_ia_total() or classement >= 0.95 * app.plafond_classement() then return 'budget'; end if;
    elsif total >= 0.95 * app.plafond_ia_espace(esp) then return 'budget';
    end if;
  end if;
  insert into app.classements_demandes (user_id, espace, empreinte, etat, demande_le, fini_le, jour, n_jour)
    values (moi, esp, p_empreinte, 'en_cours', now(), null, current_date, 1)
    on conflict (user_id, espace) do update set empreinte = excluded.empreinte, etat = 'en_cours', demande_le = now(), fini_le = null,
      n_jour = case when app.classements_demandes.jour = current_date then app.classements_demandes.n_jour + 1 else 1 end, jour = current_date;
  return 'ok';
end $$;

create or replace function app.classement_enregistrer(p_empreinte text, p_modele text, p_items jsonb, p_vus jsonb, p_cout numeric) returns void
language plpgsql security definer set search_path = app, public as $$
declare moi text := app.moi(); esp text := app.espace();
begin
  if moi is null or moi = '' then raise exception 'compte inconnu'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 40 or jsonb_typeof(p_vus) <> 'array' or jsonb_array_length(p_vus) > 800 then
    raise exception 'classement hors bornes';
  end if;
  insert into app.classements (user_id, espace, cree_le, empreinte, modele, items, vus, cout_usd)
    values (moi, esp, now(), left(p_empreinte, 40), left(p_modele, 60), p_items, p_vus, least(greatest(coalesce(p_cout, 0), 0), 1))
    on conflict (user_id, espace) do update set cree_le = now(), empreinte = excluded.empreinte, modele = excluded.modele, items = excluded.items,
      vus = excluded.vus, cout_usd = excluded.cout_usd;
  if coalesce(p_cout, 0) > 0 then insert into app.depenses_ia (poste, cout_usd, espace) values (app.poste_espace('classement-profil'), least(p_cout, 1), esp); end if;
  update app.classements_demandes set etat = 'fait', fini_le = now() where user_id = moi and espace = esp;
end $$;

create or replace function app.classement_echec(p_cout numeric default 0) returns void
language plpgsql security definer set search_path = app, public as $$
begin
  if coalesce(p_cout, 0) > 0 then insert into app.depenses_ia (poste, cout_usd, espace) values (app.poste_espace('classement-profil'), least(p_cout, 1), app.espace()); end if;
  update app.classements_demandes set etat = 'echec', fini_le = now() where user_id = app.moi() and espace = app.espace();
end $$;

-- Abonnement d'agenda : le jeton d'un espace ne sert que sur le site de cet espace.
create or replace function app.utilisateur_par_jeton(h text) returns text
  language sql stable security definer set search_path = app, public
  as $$ select user_id from app.jetons_agenda where jeton_hash = h and espace = app.espace() $$;
create or replace function app.jeton_valide(h text) returns boolean
  language sql stable security definer set search_path = app, public
  as $$ select exists (select 1 from app.jetons_agenda where jeton_hash = h and espace = app.espace()) $$;
create or replace function app.agenda_par_jeton(h text)
 returns table(id text, titre text, date_debut text, date_fin text, heure_debut text, heure_fin text, lieu text, ville text, intervenants text, resume text, lien text, valeur text, type text, date_limite text, pays text, lat double precision, lon double precision, en_ligne boolean)
 language sql stable security definer set search_path = app, public
as $$
    select e.id, e.titre, to_char(e.date_debut,'YYYY-MM-DD'), to_char(e.date_fin,'YYYY-MM-DD'), e.heure_debut, e.heure_fin, e.lieu, e.ville, e.intervenants,
      case when e.source = 'ancien-agenda' then '' else e.resume end, e.lien, a.valeur, e.type, to_char(e.date_limite,'YYYY-MM-DD'),
      e.pays, e.lat, e.lon, e.en_ligne
    from app.jetons_agenda j
    join app.avis a on a.user_id = j.user_id and a.espace = j.espace and a.valeur in ('interesse','jyvais')
    join app.evenements e on e.id = a.evenement_id and e.espace = j.espace
    where j.jeton_hash = h and j.espace = app.espace() and not e.masque and coalesce(e.date_limite, e.date_fin, e.date_debut) >= current_date - 30
    order by e.date_debut
$$;

-- Recherche par thème (019) : réservée aux chercheurs pour l'instant (consignes et budget des thèmes sont les leurs).
create or replace function app.demander_themes(termes text[], genres text[], region text) returns void
language plpgsql security definer set search_path = app, public as $$
declare i integer; t text; r text; k text;
begin
  if app.espace() <> 'chercheurs' then return; end if;
  if exists (select 1 from auth."user" u where u.id = app.moi() and u.email ilike '%@exemple.org') then return; end if;
  r := left(coalesce(region, ''), 80);
  for i in 1 .. coalesce(array_length(termes, 1), 0) loop
    t := left(btrim(termes[i]), 80);
    continue when length(t) < 2;
    k := lower(public.unaccent_immutable(t)) || '|' || lower(public.unaccent_immutable(r));
    insert into app.themes_a_chercher as x (cle, terme, region, genre) values (k, t, r, coalesce(genres[i], 'sujet'))
      on conflict (cle) do update set
        demandes = x.demandes + 1,
        statut = case when x.statut = 'ecarte' then 'attente' when x.statut = 'fait' and x.cherche_le < now() - interval '30 days' then 'attente' else x.statut end,
        demande_le = case when x.statut = 'ecarte' then now() when x.statut = 'fait' and x.cherche_le < now() - interval '30 days' then now() else x.demande_le end;
  end loop;
end $$;

-- Traductions partagées entre comptes (023, 029) : seulement entre comptes du même espace.
create or replace function app.expansions_connues(mots text[]) returns table(mot text, expansions text[], proches text[])
  language sql stable security definer set search_path = app, public
as $$
    with candidats as (
      select lower(m.mot) cle, m.user_id, m.expansions, m.proches
      from app.mots_cles m
      where m.liste = 'privilegier' and m.partageable and cardinality(m.expansions) > 1
        and m.espace = app.espace() and m.user_id <> app.moi()
        and lower(m.mot) = any (select lower(x) from unnest(mots) x)
    ), assez as (
      select cle from candidats group by cle having count(distinct user_id) >= 3
    )
    select distinct on (c.cle) c.cle, c.expansions, c.proches
    from candidats c join assez a on a.cle = c.cle
    order by c.cle, cardinality(c.proches) desc, cardinality(c.expansions) desc
$$;

-- Fonctions de la collecte qui parcourent les sujets de tous les comptes : ceux de l'espace de la tâche.
create or replace function app.noms_suivis() returns table(nom text, nb integer)
  language sql stable security definer set search_path = app, public
  as $$ select min(nom), count(distinct user_id)::int from app.personnes where sens = 'suivre' and espace = app.espace() group by lower(public.unaccent_immutable(nom)) $$;

create or replace function app.sujets_a_empreinter() returns table(texte text)
  language sql stable security definer set search_path = app, public
as $$
    select distinct btrim(m.mot) from app.mots_cles m where m.liste = 'privilegier' and btrim(m.mot) <> '' and m.espace = app.espace()
    union
    select distinct btrim(x) from app.profils p, unnest(string_to_array(replace(p.discipline, E'\n', ';'), ';')) x where length(btrim(x)) > 2 and p.espace = app.espace()
$$;

create or replace function app.sujets_a_juger() returns table(texte text, domaine boolean, disciplines text, expansions text[], proches text[])
  language sql stable security definer set search_path = app, public
as $$
    with m as (select btrim(k.mot) t, coalesce(p.discipline, '') disc, k.expansions, k.proches
               from app.mots_cles k left join app.profils p on p.user_id = k.user_id and p.espace = k.espace
               where k.liste = 'privilegier' and btrim(k.mot) <> '' and k.espace = app.espace())
    select u.t, false, u.disc,
      coalesce((select array_agg(distinct x) from m m2, unnest(m2.expansions) x where m2.t = u.t), '{}'::text[]),
      coalesce((select array_agg(distinct x) from m m2, unnest(m2.proches) x where m2.t = u.t), '{}'::text[])
    from (select distinct t, disc from m) u
    union all
    select distinct btrim(x), true, '', '{}'::text[], '{}'::text[] from app.profils p, unnest(string_to_array(replace(p.discipline, E'\n', ';'), ';')) x
      where length(btrim(x)) > 2 and p.espace = app.espace()
$$;

create or replace function app.sujets_sans_pont() returns table(mot text, nb integer)
  language sql stable security definer set search_path = app, public
as $$
    select min(m.mot), count(distinct m.user_id)::int
    from app.mots_cles m
    where m.liste = 'privilegier' and m.espace = app.espace()
      and not exists (select 1 from app.ponts p where lower(public.unaccent_immutable(p.mot_source)) = lower(public.unaccent_immutable(m.mot)))
    group by lower(public.unaccent_immutable(m.mot))
$$;

-- Suppression du compte (S5) : toutes les données de la personne, dans TOUS les espaces (les règles par ligne ne montrent
-- que l'espace courant au site). Retours et signalements gardés sans le lien vers la personne, comme oublier_moi.
create or replace function app.supprimer_mes_donnees() returns void
language plpgsql security definer set search_path = app, public as $$
declare moi text := app.moi();
begin
  if moi is null or moi = '' then return; end if;
  update app.retours set user_id = null where user_id = moi;
  update app.signalements set user_id = null, contact = '' where user_id = moi;
  delete from app.usage where user_id = moi;
  delete from app.avis where user_id = moi;
  delete from app.gouts where user_id = moi;
  delete from app.ponts_gardes where user_id = moi;
  delete from app.mots_cles where user_id = moi;
  delete from app.personnes where user_id = moi;
  delete from app.jetons_agenda where user_id = moi;
  delete from app.envois where user_id = moi;
  delete from app.classements where user_id = moi;
  delete from app.classements_demandes where user_id = moi;
  delete from app.profils where user_id = moi;
end $$;
revoke all on function app.supprimer_mes_donnees() from public;
grant execute on function app.supprimer_mes_donnees() to role_app;
