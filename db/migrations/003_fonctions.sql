-- 003 : accès étroits par fonctions, pour les rares cas où l'on n'a pas de session.

-- Abonnement d'agenda : retrouve les événements choisis par le haché du jeton, rien d'autre.
create or replace function app.jeton_valide(h text) returns boolean
  language sql stable security definer set search_path = app, public
  as $$ select exists (select 1 from app.jetons_agenda where jeton_hash = h) $$;

create or replace function app.agenda_par_jeton(h text)
  returns table (id text, titre text, date_debut text, date_fin text, heure_debut text, heure_fin text, lieu text, ville text, intervenants text, resume text, lien text)
  language sql stable security definer set search_path = app, public
  as $$
    select e.id, e.titre, to_char(e.date_debut,'YYYY-MM-DD'), to_char(e.date_fin,'YYYY-MM-DD'), e.heure_debut, e.heure_fin, e.lieu, e.ville, e.intervenants, e.resume, e.lien
    from app.jetons_agenda j
    join app.avis a on a.user_id = j.user_id and a.valeur in ('interesse','jyvais')
    join app.evenements e on e.id = a.evenement_id
    where j.jeton_hash = h and coalesce(e.date_fin, e.date_debut) >= current_date - 30
    order by e.date_debut
  $$;

revoke all on function app.jeton_valide(text), app.agenda_par_jeton(text) from public;
grant execute on function app.jeton_valide(text), app.agenda_par_jeton(text) to role_app;

-- Ponts : la collecte reçoit les sujets seuls, sans aucune trace de qui les a écrits (F19, S4).
create or replace function app.sujets_sans_pont()
  returns table (mot text, nb integer)
  language sql stable security definer set search_path = app, public
  as $$
    select min(m.mot), count(distinct m.user_id)::int
    from app.mots_cles m
    where m.liste = 'privilegier'
      and not exists (select 1 from app.ponts p where lower(public.unaccent_immutable(p.mot_source)) = lower(public.unaccent_immutable(m.mot)))
    group by lower(public.unaccent_immutable(m.mot))
  $$;
revoke all on function app.sujets_sans_pont() from public;
grant execute on function app.sujets_sans_pont() to role_collecte;

-- Noms suivis, sans qui les suit, pour la recherche dédiée de la collecte (F3).
create or replace function app.noms_suivis()
  returns table (nom text, nb integer)
  language sql stable security definer set search_path = app, public
  as $$ select min(nom), count(distinct user_id)::int from app.personnes where sens = 'suivre' group by lower(public.unaccent_immutable(nom)) $$;
revoke all on function app.noms_suivis() from public;
grant execute on function app.noms_suivis() to role_collecte;

-- Compteur des ponts gardés : mis à jour sans exposer qui a gardé quoi.
create or replace function app.recompter_ponts() returns void
  language sql volatile security definer set search_path = app, public
  as $$ update app.ponts p set gardes = (select count(*) from app.ponts_gardes g where g.pont_id = p.id and g.garde) $$;
revoke all on function app.recompter_ponts() from public;
grant execute on function app.recompter_ponts() to role_app;
