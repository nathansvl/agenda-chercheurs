-- 036 (01/12/2026) : jugement de pertinence par IA, mis en commun (choix de Nathan après la passe 3 à l'aveugle : la
-- correspondance mot à mot plafonnait à 4-6/10). Pour chaque paire (sujet, événement) présélectionnée par le sens, un
-- modèle dit si l'événement est pertinent, voisin ou hors sujet pour un spécialiste de ce sujet, avec une raison courte.
-- Le jugement ne dépend que du TEXTE du sujet : il est stocké une fois et sert à tous les comptes qui ont ce sujet.
-- Rien de personnel : ni compte, ni nombre de comptes, ni ordre.
-- sujet : même clé que app.empreintes (texte en minuscules, espaces simples : cleSujet de src/lib/tri.ts).
-- Rejouable sans erreur ni perte.
-- Retour arrière sûr : `drop table app.jugements;` (le tri retombe sur les règles mot à mot et le sens, comme avant ;
-- l'instantané ignore alors la table). Ou, sans rien effacer : TRI_JUGEMENTS=off sur Vercel.
create table if not exists app.jugements (
  sujet        text not null,
  evenement_id text not null,
  verdict      text not null check (verdict in ('pertinent', 'voisin', 'hors_sujet')),
  raison       text not null default '',
  raison_en    text not null default '',
  modele       text not null,
  juge_le      timestamptz not null default now(),
  primary key (sujet, evenement_id)
);
create index if not exists jugements_juge_le on app.jugements (juge_le);
grant select on app.jugements to role_app;
-- Le mail de la semaine (role_envoi, sans instantané) trie comme le site : même droit que pour app.empreintes (034).
grant select on app.jugements to role_envoi;
grant select, insert, update, delete on app.jugements to role_collecte;

-- La tâche des jugements (rôle collecte, sans accès aux profils) a besoin des textes des sujets et des domaines, de savoir
-- lequel est un domaine (la consigne n'est pas la même), des traductions et termes proches déjà mis en commun (023, 024), et,
-- pour un sujet, des disciplines déclarées avec lui (« droit comparé » ne se juge pas pareil pour un publiciste et pour un
-- privatiste : mesuré sur la passe 3, le sujet seul laissait 3 fois plus de hors sujet). Ni compte ni nombre de comptes :
-- deux comptes qui ont le même sujet et les mêmes disciplines ne font qu'une ligne. La clé (sujet et disciplines) est
-- calculée par collecte/juger.ts, comme par le site (cleJugement de src/lib/tri.ts).
-- Retour arrière : `drop function app.sujets_a_juger();`.
drop function if exists app.sujets_a_juger();
create function app.sujets_a_juger() returns table (texte text, domaine boolean, disciplines text, expansions text[], proches text[])
  language sql stable security definer set search_path = app, public
  as $$
    with m as (select btrim(k.mot) t, coalesce(p.discipline, '') disc, k.expansions, k.proches
               from app.mots_cles k left join app.profils p on p.user_id = k.user_id
               where k.liste = 'privilegier' and btrim(k.mot) <> '')
    select u.t, false, u.disc,
      coalesce((select array_agg(distinct x) from m m2, unnest(m2.expansions) x where m2.t = u.t), '{}'::text[]),
      coalesce((select array_agg(distinct x) from m m2, unnest(m2.proches) x where m2.t = u.t), '{}'::text[])
    from (select distinct t, disc from m) u
    union all
    select distinct btrim(x), true, '', '{}'::text[], '{}'::text[] from app.profils p, unnest(string_to_array(replace(p.discipline, E'\n', ';'), ';')) x where length(btrim(x)) > 2
  $$;
revoke all on function app.sujets_a_juger() from public;
grant execute on function app.sujets_a_juger() to role_collecte;
