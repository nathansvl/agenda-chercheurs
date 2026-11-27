-- 001 : schémas, tables, cloisonnement par ligne.
-- Exécuté par le propriétaire (neondb_owner). Les rôles de connexion sont créés par db/migrer.mjs (mots de passe).

create extension if not exists pg_trgm;
create extension if not exists unaccent;
create extension if not exists vector;

create or replace function public.unaccent_immutable(text) returns text
  language sql immutable parallel safe strict
  as $$ select public.unaccent('public.unaccent'::regdictionary, $1) $$;

create schema if not exists auth;
create schema if not exists app;

-- array_to_string est marquée STABLE ; pour du texte[] le résultat ne dépend de rien d'autre.
create or replace function app.texte_recherche(a text, b text, c text, d text[]) returns tsvector
  language sql immutable parallel safe
  as $$ select to_tsvector('simple'::regconfig, public.unaccent_immutable(coalesce(a,'') || ' ' || coalesce(b,'') || ' ' || coalesce(c,'') || ' ' || coalesce(array_to_string(d, ' '),''))) $$;
create schema if not exists app;

-- ---------- Événements (communs, publics pour les inscrits) ----------
create table if not exists app.evenements (
  id              text primary key,                -- AAAA-MM-JJ-mots-courts
  titre           text not null,
  type            text not null default 'conference',
  date_debut      date not null,
  heure_debut     text not null default '',
  heure_fin       text not null default '',
  date_fin        date,
  date_limite     date,                            -- appels, bourses
  lieu            text not null default '',
  ville           text not null default '',
  pays            text not null default 'FR',
  lat             double precision,
  lon             double precision,
  en_ligne        boolean not null default false,
  intervenants    text not null default '',
  resume          text not null default '',
  langue          text not null default 'fr',
  themes          text[] not null default '{}',
  disciplines     text[] not null default '{}',
  acces           text not null default '',
  lien            text not null,
  source          text not null default '',
  verifie_le      date,
  ajoute_le       timestamptz not null default now(),
  masque          boolean not null default false,
  recherche       tsvector generated always as (app.texte_recherche(titre, resume, intervenants, themes)) stored
);

-- ---------- Ponts entre disciplines (communs) ----------
create table if not exists app.ponts (
  id            bigserial primary key,
  mot_source    text not null,
  discipline    text not null,
  equivalent    text not null,
  langue        text not null default 'fr',
  gardes        integer not null default 0,     -- nombre de profils qui l'ont gardé
  cree_le       timestamptz not null default now(),
  unique (mot_source, discipline, equivalent, langue)
);

-- ---------- Profil (privé, une ligne par personne) ----------
create table if not exists app.profils (
  user_id          text primary key,
  langue           text not null default 'fr',
  discipline       text not null default '',
  depart_libelle   text not null default '',
  depart_lat       double precision,            -- arrondi au km à l'enregistrement
  depart_lon       double precision,
  transport        text not null default 'train' check (transport in ('train','voiture','les_deux')),
  temps_max_min    integer not null default 120,
  temps_exception_min integer not null default 300,
  curiosite        smallint not null default 1 check (curiosite between 0 and 2),
  types            text[] not null default '{colloque,seminaire,appel,soutenance,conference,rencontre,exposition,en_ligne}',
  onboarding_fini  boolean not null default false,
  cree_le          timestamptz not null default now(),
  maj_le           timestamptz not null default now()
);

create table if not exists app.mots_cles (
  id        bigserial primary key,
  user_id   text not null,
  mot       text not null,
  liste     text not null check (liste in ('privilegier','eviter')),
  cree_le   timestamptz not null default now(),
  unique (user_id, mot, liste)
);

create table if not exists app.ponts_gardes (
  user_id   text not null,
  pont_id   bigint not null references app.ponts(id) on delete cascade,
  garde     boolean not null,
  primary key (user_id, pont_id)
);

create table if not exists app.personnes (
  id        bigserial primary key,
  user_id   text not null,
  nom       text not null,
  sens      text not null check (sens in ('suivre','eviter')),
  cree_le   timestamptz not null default now(),
  unique (user_id, nom, sens)
);

create table if not exists app.avis (
  user_id       text not null,
  evenement_id  text not null references app.evenements(id) on delete cascade,
  valeur        text not null check (valeur in ('interesse','jyvais','pas_pour_moi')),
  le            timestamptz not null default now(),
  primary key (user_id, evenement_id)
);

create table if not exists app.jetons_agenda (
  user_id     text primary key,
  jeton_hash  text not null unique,             -- sha256 du jeton ; le jeton n'est jamais stocké en clair
  cree_le     timestamptz not null default now()
);

create table if not exists app.retours (
  id          bigserial primary key,
  user_id     text,                              -- null pour un retour anonyme
  page        text not null default '',
  fonction    text not null default '',
  message     text not null,
  statut      text not null default 'recu' check (statut in ('recu','etude','prevu','fait','repondu')),
  reponse     text not null default '',
  version     text not null default '',
  cree_le     timestamptz not null default now()
);

create table if not exists app.signalements (
  id          bigserial primary key,
  user_id     text,
  lien        text not null,
  note        text not null default '',
  organisateur boolean not null default false,
  contact     text not null default '',          -- seulement pour un organisateur qui le donne
  statut      text not null default 'a_verifier',
  cree_le     timestamptz not null default now()
);

create table if not exists app.envois (
  id          bigserial primary key,
  user_id     text not null,
  semaine     date not null,
  evenements  text[] not null,
  envoye_le   timestamptz,
  unique (user_id, semaine)
);

create index if not exists evenements_date on app.evenements (date_debut);
create index if not exists evenements_recherche on app.evenements using gin (recherche);
create index if not exists evenements_titre_trgm on app.evenements using gin (titre gin_trgm_ops);
create index if not exists evenements_intervenants_trgm on app.evenements using gin (intervenants gin_trgm_ops);
