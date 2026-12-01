-- 032 (01/12/2026) : tri par le sens. Empreintes sémantiques des événements et des sujets, calculées par un petit modèle
-- libre exécuté en local ou dans une tâche GitHub (collecte/empreintes), jamais par une API. Rejouable sans erreur ni perte.
-- Retour arrière sûr : `drop function app.sujets_a_empreinter(); drop table app.empreintes;` (le tri retombe alors sur les
-- seules règles mot à mot, rien d'autre ne lit cette table).

-- genre 'evenement' : cle = id de l'événement ; genre 'sujet' : cle = texte du sujet ou du domaine en minuscules, sans
-- rien qui désigne la personne (le même texte sert à tous les comptes qui l'ont). vecteur : composantes sur 8 bits (x 127).
-- texte_hash : empreinte du texte embarqué ; un titre ou un résumé modifié se recalcule au passage suivant.
create table if not exists app.empreintes (
  genre      text not null check (genre in ('evenement', 'sujet')),
  cle        text not null,
  modele     text not null,
  texte_hash text not null,
  vecteur    bytea not null,
  maj_le     timestamptz not null default now(),
  primary key (genre, modele, cle)
);
grant select on app.empreintes to role_app;
grant select, insert, update, delete on app.empreintes to role_collecte;

-- La tâche des empreintes (rôle collecte, sans accès aux profils) a besoin des textes des sujets et des domaines, et de
-- rien d'autre : ni compte, ni nombre de comptes, ni ordre. Une seule fonction, bornée à ces textes.
create or replace function app.sujets_a_empreinter() returns table (texte text)
  language sql stable security definer set search_path = app, public
  as $$
    select distinct btrim(m.mot) from app.mots_cles m where m.liste = 'privilegier' and btrim(m.mot) <> ''
    union
    select distinct btrim(x) from app.profils p, unnest(string_to_array(replace(p.discipline, E'\n', ';'), ';')) x where length(btrim(x)) > 2
  $$;
revoke all on function app.sujets_a_empreinter() from public;
grant execute on function app.sujets_a_empreinter() to role_collecte;
