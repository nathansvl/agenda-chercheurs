-- 058 (14/12/2026) : suggestions de sujets pendant la saisie (C1, « D'autres chercheurs suivent aussi »).
-- NON APPLIQUÉE : à appliquer seulement après l'accord de Nathan sur la confidentialité (voir plus bas).
-- Sans elle, le site fonctionne : src/pages/api/compter.ts vérifie que la fonction existe (to_regprocedure) et s'en passe.
--
-- Pour chaque sujet donné, les AUTRES sujets que suivent aussi les comptes qui le suivent. Mêmes garde-fous que
-- app.expansions_connues (023, 029, 049, 060) :
--   - seuls les comptes de l'espace courant, jamais celui qui demande (app.moi()) ;
--   - SEC05 (revue du 14/12/2026) : seuls les comptes réels et anciens comptent (app.compte_reel_ancien : adresse hors
--     comptes de test, inscrit depuis 30 jours au moins, accueil fini). Avant, deux comptes d'essai créés pour l'occasion
--     suffisaient à compléter le seuil, et la fonction devenait un test d'appartenance sur UNE vraie personne ;
--   - un sujet n'est rendu que si au moins 3 de ces comptes suivent À LA FOIS le sujet donné et lui ;
--   - le sujet de départ doit lui aussi être partageable chez ces comptes (SEC05), comme le sujet rendu (029) ;
--   - ni compte, ni nom, ni nombre de comptes dans la réponse : le texte du sujet et le sujet de départ, c'est tout.
-- Ce que la fonction révèle : qu'au moins trois inscrits réels, inscrits depuis un mois, suivent ensemble deux sujets.
-- C'est la décision à faire valider par Nathan (les sujets sont des textes libres, un sujet très rare suivi par trois
-- collègues d'une même équipe peut se deviner). Le seuil de 3 peut être relevé sans toucher au code.

-- Compte qui peut compter dans un seuil de partage (même définition que dans 060, rejouable dans les deux ordres).
create or replace function app.compte_reel_ancien(p_user text) returns boolean
  language sql stable security definer set search_path = app, public
as $$
  select exists (
    select 1 from auth."user" u join app.profils p on p.user_id = u.id and p.espace = app.espace()
    where u.id = p_user and not app.est_compte_test(u.email) and p.onboarding_fini
      and u."createdAt" <= now() - interval '30 days')
$$;
revoke all on function app.compte_reel_ancien(text) from public;

create or replace function app.sujets_suivis_avec(mots text[]) returns table(avec text, mot text)
  language sql stable security definer set search_path = app, public
as $$
    with depart as (
      select distinct lower(btrim(x)) cle from unnest(mots) x where btrim(x) <> ''
    ), suiveurs as (
      select d.cle, m.user_id
      from app.mots_cles m join depart d on lower(btrim(m.mot)) = d.cle
      where m.liste = 'privilegier' and m.partageable and m.espace = app.espace() and m.user_id <> app.moi()
        and app.compte_reel_ancien(m.user_id)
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
