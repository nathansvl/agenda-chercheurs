-- 058 (14/12/2026) : suggestions de sujets pendant la saisie (C1, « D'autres chercheurs suivent aussi »).
-- NON APPLIQUÉE : à appliquer seulement après l'accord de Nathan sur la confidentialité (voir plus bas).
-- Sans elle, le site fonctionne : src/pages/api/compter.ts vérifie que la fonction existe (to_regprocedure) et s'en passe.
--
-- Pour chaque sujet donné, les AUTRES sujets que suivent aussi les comptes qui le suivent. Mêmes garde-fous que
-- app.expansions_connues (023, 029, 049) :
--   - seuls les comptes de l'espace courant, jamais celui qui demande (app.moi()) ;
--   - un sujet n'est rendu que si au moins 3 comptes distincts suivent À LA FOIS le sujet donné et lui ;
--   - ni compte, ni nom, ni nombre de comptes dans la réponse : le texte du sujet et le sujet de départ, c'est tout ;
--   - seules les lignes partageables (029) : un sujet dont la traduction a été refusée ou détournée n'est jamais rendu.
-- Ce que la fonction révèle : qu'au moins trois personnes de l'outil suivent ensemble deux sujets. C'est la décision à
-- faire valider par Nathan (les sujets sont des textes libres, un sujet très rare suivi par trois collègues d'une même
-- équipe peut se deviner). Le seuil de 3 peut être relevé sans toucher au code.
create or replace function app.sujets_suivis_avec(mots text[]) returns table(avec text, mot text)
  language sql stable security definer set search_path = app, public
as $$
    with depart as (
      select distinct lower(btrim(x)) cle from unnest(mots) x where btrim(x) <> ''
    ), suiveurs as (
      select d.cle, m.user_id
      from app.mots_cles m join depart d on lower(btrim(m.mot)) = d.cle
      where m.liste = 'privilegier' and m.espace = app.espace() and m.user_id <> app.moi()
    ), autres as (
      select s.cle avec, lower(btrim(m.mot)) cle, min(btrim(m.mot)) mot, count(distinct m.user_id) n
      from suiveurs s join app.mots_cles m on m.user_id = s.user_id
      where m.liste = 'privilegier' and m.partageable and m.espace = app.espace()
        and lower(btrim(m.mot)) <> s.cle and lower(btrim(m.mot)) not in (select cle from depart)
      group by s.cle, lower(btrim(m.mot))
    )
    select avec, mot from autres where n >= 3 order by avec, n desc, mot limit 60
$$;
revoke all on function app.sujets_suivis_avec(text[]) from public;
grant execute on function app.sujets_suivis_avec(text[]) to role_app;
