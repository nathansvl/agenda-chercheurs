-- 060 (14/12/2026, revue de code, constat SEC05) : APPLIQUÉE le 14/12/2026. Rejouable, n'efface rien (create or replace seulement).
--
-- app.expansions_connues (023, 029, 049) rend les traductions d'un sujet quand au moins 3 AUTRES comptes le suivent. Le
-- seuil se complétait avec deux comptes d'essai créés pour l'occasion (connexion par code, adresses libres) : la réponse
-- disait alors si UNE vraie personne suivait le sujet deviné. Désormais seuls comptent les comptes réels et anciens
-- (app.compte_reel_ancien : adresse hors comptes de test, inscrit depuis 30 jours au moins, accueil fini).
-- Effet attendu : tant qu'il y a peu d'inscrits anciens, moins de traductions reprises d'un autre compte ; le sujet est
-- alors traduit à l'enregistrement comme avant 023 (dans le plafond de dépense existant).

create or replace function app.compte_reel_ancien(p_user text) returns boolean
  language sql stable security definer set search_path = app, public
as $$
  select exists (
    select 1 from auth."user" u join app.profils p on p.user_id = u.id and p.espace = app.espace()
    where u.id = p_user and not app.est_compte_test(u.email) and p.onboarding_fini
      and u."createdAt" <= now() - interval '30 days')
$$;
revoke all on function app.compte_reel_ancien(text) from public;

create or replace function app.expansions_connues(mots text[]) returns table(mot text, expansions text[], proches text[])
  language sql stable security definer set search_path = app, public
as $$
    with candidats as (
      select lower(m.mot) cle, m.user_id, m.expansions, m.proches
      from app.mots_cles m
      where m.liste = 'privilegier' and m.partageable and cardinality(m.expansions) > 1
        and m.espace = app.espace() and m.user_id <> app.moi()
        and lower(m.mot) = any (select lower(x) from unnest(mots) x)
        and app.compte_reel_ancien(m.user_id)
    ), assez as (
      select cle from candidats group by cle having count(distinct user_id) >= 3
    )
    select distinct on (c.cle) c.cle, c.expansions, c.proches
    from candidats c join assez a on a.cle = c.cle
    order by c.cle, cardinality(c.proches) desc, cardinality(c.expansions) desc
$$;
revoke all on function app.expansions_connues(text[]) from public;
grant execute on function app.expansions_connues(text[]) to role_app;
