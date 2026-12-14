-- 059 (14/12/2026, revue du 14/12, SEC02 et SEC04) : à APPLIQUER par la session principale. Rejouable, rien n'est effacé.
-- Le code du site marche avant comme après (src/lib/var-abonnes-site.ts lit 'plafond' s'il arrive, sinon rien ne change).
--
-- 1) SEC02 : app.abonne_demander rend 'plafond' pour TOUTE demande quand les 60 demandes par heure de l'espace sont
--    atteintes, adresse connue ou non. Avant, seule une adresse nouvelle le recevait : la page aurait pu dire « réessayez »
--    à l'une et « regardez votre boîte » à l'autre, ce qui laissait sonder la liste. La limite par bloc d'IP (5 par heure,
--    10 par jour) se fait côté site avec app.autoriser (026), sans table nouvelle.
-- 2) SEC04 : les liens des sorties grand public (hors chercheurs) doivent être en http ou https, comme reservation_lien
--    (053). « not valid » : les lignes déjà en base ne sont pas contrôlées (587 liens, tous en http(s) le 14/12) ; toute
--    nouvelle écriture l'est. Les chercheurs ne sont pas concernés (leur collecte filtre déjà, lienHttp à l'affichage).
--    La collecte du Var filtre aussi en amont (collecte/var-importer.mjs) : une ligne au lien piégé perd son lien au lieu
--    de faire échouer l'import.

create or replace function app.abonne_demander(p_email text, p_profil jsonb)
returns table (id uuid, statut text, a_envoyer boolean)
language plpgsql security definer set search_path = app, pg_temp as $$
#variable_conflict use_column
declare
  e text := app.espace();
  a app.abonnes;
  recentes int;
begin
  if e = 'chercheurs' then raise exception 'espace sans abonnés'; end if;
  -- Ménage léger : demandes jamais confirmées et désinscrits depuis plus de 30 jours (minimisation des données).
  delete from app.abonnes x where x.espace = e and ((x.statut = 'en_attente' and x.demande_le < now() - interval '30 days')
    or (x.statut = 'desinscrit' and x.desinscrit_le < now() - interval '30 days'));
  select count(*) into recentes from app.abonnes x where x.espace = e and x.demande_le > now() - interval '1 hour';
  select * into a from app.abonnes x where x.espace = e and x.email = lower(p_email) for update;
  if not found then
    if recentes >= 60 then return query select null::uuid, 'plafond'::text, false; return; end if;
    insert into app.abonnes (espace, email, profil, demandes_jour) values (e, lower(p_email), coalesce(p_profil, '{}'::jsonb), 1) returning * into a;
    return query select a.id, a.statut, true; return;
  end if;
  if a.jour_demandes <> current_date then a.demandes_jour := 0; end if;
  -- 059 : plafond global atteint, la réponse est la même que l'adresse soit connue ou non (la page dit « réessayez plus
  -- tard » sans rien révéler) ; la limite de 3 par adresse et par jour reste silencieuse.
  if recentes >= 60 then return query select null::uuid, 'plafond'::text, false; return; end if;
  if a.demandes_jour >= 3 then return query select a.id, a.statut, false; return; end if;
  if a.statut = 'confirme' then
    update app.abonnes x set demandes_jour = a.demandes_jour + 1, jour_demandes = current_date where x.id = a.id;
  else
    -- En attente ou désinscrit : nouvelle demande, nouveau profil, nouvelle confirmation nécessaire.
    update app.abonnes x set statut = 'en_attente', profil = coalesce(p_profil, '{}'::jsonb), profil_maj_le = now(), demande_le = now(),
      desinscrit_le = null, demandes_jour = a.demandes_jour + 1, jour_demandes = current_date where x.id = a.id;
    a.statut := 'en_attente';
  end if;
  return query select a.id, a.statut, true;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'evenements_lien_http_hors_chercheurs') then
    alter table app.evenements add constraint evenements_lien_http_hors_chercheurs
      check (espace = 'chercheurs' or lien = '' or lien ~* '^https?://') not valid;
  end if;
end $$;
