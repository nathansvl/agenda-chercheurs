-- 029 : données partagées entre comptes (30/11/2026, revue R26, R30 et R41). Rejouable sans erreur, aucune perte.
-- À appliquer AVANT de déployer le code qui l'accompagne (profil.ts lit et écrit mots_cles.partageable, ponts.ts appelle app.cle_sujet).

-- R26 : un résultat du modèle n'est partagé que s'il a été obtenu à partir du sujet SEUL (un appel par sujet, sans la
-- discipline libre du profil ni les autres sujets du compte). Un compte ne peut alors influencer que la réponse à la
-- chaîne exacte qu'il a tapée, et toute autre personne qui tape cette chaîne aurait obtenu la même chose.
-- Les lignes calculées avant le 30/11/2026 (avec la discipline dans la consigne) restent pour leur compte, jamais partagées.
alter table app.mots_cles add column if not exists partageable boolean not null default false;

-- R30 : la fonction ne répond que si au moins 3 AUTRES comptes suivent le même sujet avec un résultat partageable.
-- Elle ne révèle donc plus qu'un sujet rare (nom d'un projet, d'une thèse) est suivi par quelqu'un.
-- R26 : seules les lignes partageables sont lues, donc jamais un résultat produit avec une consigne détournée.
create or replace function app.expansions_connues(mots text[]) returns table (mot text, expansions text[], proches text[])
  language sql stable security definer set search_path = app, public
  as $$
    with candidats as (
      select lower(m.mot) cle, m.user_id, m.expansions, m.proches
      from app.mots_cles m
      where m.liste = 'privilegier' and m.partageable and cardinality(m.expansions) > 1
        and m.user_id <> app.moi()
        and lower(m.mot) = any (select lower(x) from unnest(mots) x)
    ), assez as (
      select cle from candidats group by cle having count(distinct user_id) >= 3
    )
    select distinct on (c.cle) c.cle, c.expansions, c.proches
    from candidats c join assez a on a.cle = c.cle
    order by c.cle, cardinality(c.proches) desc, cardinality(c.expansions) desc
  $$;
revoke all on function app.expansions_connues(text[]) from public;
grant execute on function app.expansions_connues(text[]) to role_app;

-- R41 : clé de comparaison d'un sujet, calquée sur normaliser() de src/lib/tri.ts (décomposition, accents retirés,
-- minuscules, apostrophes et tout ce qui n'est ni lettre ni chiffre latins remplacés par une espace). Elle sert à ne lire
-- que les ponts des sujets de la personne ; le code refait la comparaison exacte derrière.
create or replace function app.cle_sujet(s text) returns text
  language sql immutable parallel safe strict
  as $$
    select trim(regexp_replace(regexp_replace(lower(regexp_replace(normalize(s, NFD), '[\^`\u00a8\u00af\u00b4\u00b7\u00b8\u02b0-\u036f]', '', 'g')),
      '[\u2019'']', ' ', 'g'), '[^a-z0-9]+', ' ', 'g'))
  $$;
-- Fonction pure, laissée exécutable par tous les rôles : chaque écriture dans app.ponts recalcule l'index.
create index if not exists ponts_cle_sujet on app.ponts (app.cle_sujet(mot_source));
