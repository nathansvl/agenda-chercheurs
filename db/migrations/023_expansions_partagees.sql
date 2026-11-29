-- 023 : traductions et synonymes d'un sujet partagés entre comptes (30/11/2026). Pendant la saisie, le compteur ne
-- connaissait les traductions qu'après l'enregistrement : « droit américain » ignorait American law, US law... Ne renvoie
-- que des listes de mots déjà calculées pour le même sujet, jamais qui les a demandées.
create or replace function app.expansions_connues(mots text[]) returns table (mot text, expansions text[])
  language sql stable security definer set search_path = app, public
  as $$
    select distinct on (lower(m.mot)) lower(m.mot), m.expansions
    from app.mots_cles m
    where m.liste = 'privilegier' and cardinality(m.expansions) > 1 and lower(m.mot) = any (select lower(x) from unnest(mots) x)
    order by lower(m.mot), cardinality(m.expansions) desc
  $$;
revoke all on function app.expansions_connues(text[]) from public;
grant execute on function app.expansions_connues(text[]) to role_app;
