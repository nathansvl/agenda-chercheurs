-- 037 (02/12/2026) : classement par profil fait par Claude Opus 5.5, posé sur le tri A2 (choix de Nathan après l'essai A1
-- à l'aveugle). Un classement par compte : les 20 événements retenus (identifiant, rang, bande « coeur » ou « cote », ligne
-- « pourquoi pour toi »), les identifiants que le modèle a vus (présélection), l'empreinte du profil classé et sa date.
-- Écrit par la tâche envoi/classer.ts (rôle role_envoi, qui lit déjà les profils pour le mail de la semaine) ; lu par le
-- site (role_app, sa propre ligne seulement) et par le mail de la semaine.
-- Ce qui part chez Anthropic : disciplines, sujets, ville de départ et trajet, personnes suivies, langue ; ni nom ni adresse.
-- Plafond : poste « classement-profil » de app.depenses_ia, 10 $ par mois par défaut (BUDGET_CLASSEMENT_USD), dans le
-- plafond commun, porté de 50 à 60 $ par mois (décision de Nathan du 02/12/2026).
-- Rejouable sans erreur. Retour arrière : `drop table app.classements, app.classements_lots;` (le site retombe sur A2), ou,
-- sans rien effacer, CLASSEMENT=off sur Vercel.
create table if not exists app.classements (
  user_id    text primary key,
  cree_le    timestamptz not null default now(),
  empreinte  text not null,
  modele     text not null,
  items      jsonb not null default '[]'::jsonb,
  vus        jsonb not null default '[]'::jsonb,
  cout_usd   numeric not null default 0
);
alter table app.classements enable row level security;
alter table app.classements force row level security;
drop policy if exists soi on app.classements;
create policy soi on app.classements for select to role_app using (user_id = app.moi());
drop policy if exists soi_effacer on app.classements;
create policy soi_effacer on app.classements for delete to role_app using (user_id = app.moi());
-- Lecture et effacement de sa propre ligne (suppression du compte, src/pages/api/supprimer.ts) ; jamais d'écriture.
grant select, delete on app.classements to role_app;
drop policy if exists envoi_tout on app.classements;
create policy envoi_tout on app.classements for all to role_envoi using (true) with check (true);
grant select, insert, update, delete on app.classements to role_envoi;

-- Lots hebdomadaires (Message Batches, moitié prix) en cours : la tâche les relève au passage suivant. demandes : pour
-- chaque custom_id, le compte, l'empreinte du profil, la table des codes et les identifiants vus. Rien d'autre de personnel.
create table if not exists app.classements_lots (
  lot_id     text primary key,
  cree_le    timestamptz not null default now(),
  statut     text not null default 'en_cours' check (statut in ('en_cours', 'releve', 'abandonne')),
  demandes   jsonb not null,
  releve_le  timestamptz
);
grant select, insert, update, delete on app.classements_lots to role_envoi;

-- La tâche note son coût et lit ce qui reste dans le plafond (collecte/budget.mjs).
grant select, insert on app.depenses_ia to role_envoi;

-- Plafond commun porté à 60 $ par mois (031 le fixait à 50 $ pour la traduction des sujets par le site).
create or replace function app.budget_site_ok() returns boolean
  language sql stable security definer set search_path = app, public
  as $$ select coalesce(sum(cout_usd), 0) < 60 from app.depenses_ia where le >= date_trunc('month', now()) $$;
