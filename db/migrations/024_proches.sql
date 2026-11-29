-- 024 : termes proches d'un sujet (30/11/2026, demande de Nathan) : notions, institutions et objets voisins du même
-- domaine, en plusieurs langues (« droit américain » : Cour suprême, executive orders, Constitution des États-Unis...).
-- Ils comptent moitié moins qu'une traduction et sont affichés comme « sujet voisin ».
alter table app.mots_cles add column if not exists proches text[] not null default '{}';
drop function if exists app.expansions_connues(text[]);
create function app.expansions_connues(mots text[]) returns table (mot text, expansions text[], proches text[])
  language sql stable security definer set search_path = app, public
  as $$
    select distinct on (lower(m.mot)) lower(m.mot), m.expansions, m.proches
    from app.mots_cles m
    where m.liste = 'privilegier' and cardinality(m.expansions) > 1 and lower(m.mot) = any (select lower(x) from unnest(mots) x)
    order by lower(m.mot), cardinality(m.proches) desc, cardinality(m.expansions) desc
  $$;
revoke all on function app.expansions_connues(text[]) from public;
grant execute on function app.expansions_connues(text[]) to role_app;
