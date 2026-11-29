-- 019 : recherche complémentaire par l'IA pour les sujets et domaines qui trouvent trop peu d'événements (demande de Nathan
-- du 29/11/2026). La file ne garde QUE des mots et une commune de départ : aucun identifiant de personne, aucun profil.
-- Un thème cherché il y a moins de 30 jours n'est pas recherché de nouveau. Les dépenses sont journalisées pour tenir le budget.
create table if not exists app.themes_a_chercher (
  cle          text primary key,          -- terme normalisé | région normalisée
  terme        text not null,
  region       text not null default '',  -- commune de départ telle qu'affichée (déjà arrondie), ou vide
  genre        text not null default 'sujet' check (genre in ('sujet', 'domaine')),
  demandes     integer not null default 1,
  demande_le   timestamptz not null default now(),
  cherche_le   timestamptz,
  statut       text not null default 'attente' check (statut in ('attente', 'en_cours', 'fait'))
);
create index if not exists themes_attente on app.themes_a_chercher (statut, demande_le);

create table if not exists app.depenses_ia (
  le       timestamptz not null default now(),
  poste    text not null,
  cout_usd numeric(10, 4) not null
);

-- Appelée par le site : met en file les termes qui trouvent trop peu (le site en décide), sans dire pour qui.
create or replace function app.demander_themes(termes text[], genres text[], region text)
  returns void language plpgsql volatile security definer set search_path = app, public as $$
declare i integer; t text; r text; k text;
begin
  r := left(coalesce(region, ''), 80);
  for i in 1 .. coalesce(array_length(termes, 1), 0) loop
    t := left(btrim(termes[i]), 80);
    continue when length(t) < 2;
    k := lower(public.unaccent_immutable(t)) || '|' || lower(public.unaccent_immutable(r));
    insert into app.themes_a_chercher as x (cle, terme, region, genre) values (k, t, r, coalesce(genres[i], 'sujet'))
      on conflict (cle) do update set
        demandes = x.demandes + 1,
        -- Remis en file seulement si la dernière recherche date de plus de 30 jours.
        statut = case when x.statut = 'fait' and x.cherche_le < now() - interval '30 days' then 'attente' else x.statut end,
        demande_le = case when x.statut = 'fait' and x.cherche_le < now() - interval '30 days' then now() else x.demande_le end;
  end loop;
end $$;
revoke all on function app.demander_themes(text[], text[], text) from public;
grant execute on function app.demander_themes(text[], text[], text) to role_app;

-- Pour l'agenda : parmi ces termes, ceux dont la recherche est en attente ou en cours.
create or replace function app.themes_en_recherche(termes text[], region text)
  returns table (terme text) language sql stable security definer set search_path = app, public as $$
  select x.terme from app.themes_a_chercher x
  where x.statut in ('attente', 'en_cours')
    and x.cle = any (select lower(public.unaccent_immutable(left(btrim(t), 80))) || '|' || lower(public.unaccent_immutable(left(coalesce(region, ''), 80))) from unnest(termes) t)
$$;
revoke all on function app.themes_en_recherche(text[], text) from public;
grant execute on function app.themes_en_recherche(text[], text) to role_app;

grant select, update on app.themes_a_chercher to role_collecte;
grant select, insert on app.depenses_ia to role_collecte;
