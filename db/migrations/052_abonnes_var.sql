-- 052 (09/12/2026) : abonnés du mail du jeudi d'un espace grand public (le Var d'abord), SANS compte. Choix dans
-- ETAT-DE-L-ART.md, « Mail du jeudi du Var » : une table à part plutôt que les comptes Better Auth (auth."user" est commun
-- aux espaces) ou un routeur tiers.
--
-- Une ligne par adresse et par espace : l'adresse, le profil copié du cookie aa_var (départ, centres d'intérêt, enfants,
-- jours, prix ; rien d'autre), l'état (en attente de confirmation, confirmé, désinscrit) et ses dates (preuve du
-- consentement). Les espaces « chercheurs » n'y ont jamais de ligne (contrainte), et la tâche des chercheurs ne la lit pas.
--
-- Accès :
--  - le site (role_app) n'a AUCUN droit direct sur la table : il passe par les fonctions app.abonne_* ci-dessous, qui ne
--    touchent qu'une ligne donnée par son identifiant (aléatoire, transmis dans un lien signé) et dans l'espace courant ;
--    impossible d'en lister ou d'en lire une autre ;
--  - la tâche d'envoi (role_envoi) lit les abonnés CONFIRMÉS de l'espace de la tâche (ESPACE=var), et tient l'historique
--    des envois (app.envois_abonnes) qui empêche un second mail la même semaine.
-- Rejouable.

create table if not exists app.abonnes (
  id              uuid primary key default gen_random_uuid(),
  espace          text not null default app.espace() references app.espaces(espace) check (espace <> 'chercheurs'),
  email           text not null check (email = lower(email) and length(email) between 6 and 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  profil          jsonb not null default '{}'::jsonb check (jsonb_typeof(profil) = 'object' and length(profil::text) <= 4000),
  statut          text not null default 'en_attente' check (statut in ('en_attente', 'confirme', 'desinscrit')),
  demande_le      timestamptz not null default now(),
  confirme_le     timestamptz,
  desinscrit_le   timestamptz,
  profil_maj_le   timestamptz not null default now(),
  -- Limite des mails de confirmation par adresse : 3 par jour (une adresse tapée par un tiers ne reçoit pas de rafale).
  demandes_jour   int not null default 0,
  jour_demandes   date not null default current_date,
  unique (espace, email)
);
create index if not exists abonnes_envoi on app.abonnes (espace, statut) where statut = 'confirme';
create index if not exists abonnes_demande on app.abonnes (espace, demande_le);

-- Historique des envois : une ligne par abonné et par semaine (le jeudi de la semaine). Réservée AVANT l'envoi, rendue si
-- l'envoi échoue (même principe que app.envois chez les chercheurs, U6 et R08).
create table if not exists app.envois_abonnes (
  abonne_id   uuid not null references app.abonnes(id) on delete cascade,
  espace      text not null default app.espace() references app.espaces(espace),
  semaine     date not null,
  envoye_le   timestamptz,
  primary key (abonne_id, semaine)
);

alter table app.abonnes enable row level security;
alter table app.envois_abonnes enable row level security;
-- Pas de « force » : les fonctions app.abonne_* tournent avec les droits du propriétaire, qui doit voir la ligne visée.

revoke all on app.abonnes, app.envois_abonnes from public, role_app, role_auth, role_collecte, role_suivi;
grant select on app.abonnes to role_envoi;
grant select, insert, update, delete on app.envois_abonnes to role_envoi;

drop policy if exists envoi_lire on app.abonnes;
create policy envoi_lire on app.abonnes for select to role_envoi using (espace = app.espace() and statut = 'confirme');
drop policy if exists envoi_tout on app.envois_abonnes;
create policy envoi_tout on app.envois_abonnes for all to role_envoi using (espace = app.espace()) with check (espace = app.espace());

-- ---------- Fonctions du site (role_app) ----------
-- Toutes refusent l'espace « chercheurs » et ne voient que l'espace courant (app.espace, posé d'après le nom d'hôte).

-- Demande d'inscription. Renvoie l'identifiant, l'état et s'il faut envoyer un mail (confirmation, ou rappel du lien de
-- gestion pour une adresse déjà confirmée). Le profil d'une adresse déjà confirmée n'est PAS remplacé : n'importe qui peut
-- taper l'adresse de quelqu'un d'autre ; seul le lien de gestion (reçu dans la boîte) change le profil.
-- Garde-fous : 3 mails par adresse et par jour, 60 demandes par heure pour tout l'espace.
create or replace function app.abonne_demander(p_email text, p_profil jsonb)
returns table (id uuid, statut text, a_envoyer boolean)
language plpgsql security definer set search_path = app, pg_temp as $$
#variable_conflict use_column
declare
  e text := app.espace();
  a app.abonnes;
  recentes int;
begin
  if e = 'chercheurs' then raise exception 'espace sans abonnés'; end if;
  -- Ménage léger : demandes jamais confirmées et désinscrits depuis plus de 30 jours (minimisation des données).
  delete from app.abonnes x where x.espace = e and ((x.statut = 'en_attente' and x.demande_le < now() - interval '30 days')
    or (x.statut = 'desinscrit' and x.desinscrit_le < now() - interval '30 days'));
  select count(*) into recentes from app.abonnes x where x.espace = e and x.demande_le > now() - interval '1 hour';
  select * into a from app.abonnes x where x.espace = e and x.email = lower(p_email) for update;
  if not found then
    if recentes >= 60 then return query select null::uuid, 'plafond'::text, false; return; end if;
    insert into app.abonnes (espace, email, profil, demandes_jour) values (e, lower(p_email), coalesce(p_profil, '{}'::jsonb), 1) returning * into a;
    return query select a.id, a.statut, true; return;
  end if;
  if a.jour_demandes <> current_date then a.demandes_jour := 0; end if;
  if a.demandes_jour >= 3 or recentes >= 60 then return query select a.id, a.statut, false; return; end if;
  if a.statut = 'confirme' then
    update app.abonnes x set demandes_jour = a.demandes_jour + 1, jour_demandes = current_date where x.id = a.id;
  else
    -- En attente ou désinscrit : nouvelle demande, nouveau profil, nouvelle confirmation nécessaire.
    update app.abonnes x set statut = 'en_attente', profil = coalesce(p_profil, '{}'::jsonb), profil_maj_le = now(), demande_le = now(),
      desinscrit_le = null, demandes_jour = a.demandes_jour + 1, jour_demandes = current_date where x.id = a.id;
    a.statut := 'en_attente';
  end if;
  return query select a.id, a.statut, true;
end $$;

-- Confirmation (lien du mail, valable 7 jours). Renvoie le nouvel état, ou 'expire', ou 'inconnu'.
create or replace function app.abonne_confirmer(p_id uuid)
returns text language plpgsql security definer set search_path = app, pg_temp as $$
declare s text; d timestamptz;
begin
  select x.statut, x.demande_le into s, d from app.abonnes x where x.id = p_id and x.espace = app.espace() and x.espace <> 'chercheurs' for update;
  if not found then return 'inconnu'; end if;
  if s = 'confirme' then return s; end if;
  if s <> 'en_attente' or d < now() - interval '7 days' then return 'expire'; end if;
  update app.abonnes set statut = 'confirme', confirme_le = now() where id = p_id;
  return 'confirme';
end $$;

-- Lecture d'une ligne (page de gestion).
create or replace function app.abonne_lire(p_id uuid)
returns table (email text, statut text, profil jsonb, confirme_le timestamptz)
language sql stable security definer set search_path = app, pg_temp as $$
  select x.email, x.statut, x.profil, x.confirme_le from app.abonnes x where x.id = p_id and x.espace = app.espace() and x.espace <> 'chercheurs'
$$;

-- Nouveau profil (bouton « reprendre mes réglages » de la page de gestion, ou réglages enregistrés dans le navigateur
-- qui a confirmé). Seulement pour un abonné confirmé.
create or replace function app.abonne_profil(p_id uuid, p_profil jsonb)
returns boolean language sql security definer set search_path = app, pg_temp as $$
  with m as (update app.abonnes x set profil = p_profil, profil_maj_le = now()
    where x.id = p_id and x.espace = app.espace() and x.espace <> 'chercheurs' and x.statut = 'confirme' returning 1)
  select exists (select 1 from m)
$$;

-- Désinscription (un clic) : plus aucun mail, profil effacé tout de suite, adresse effacée au bout de 30 jours.
create or replace function app.abonne_desinscrire(p_id uuid)
returns boolean language sql security definer set search_path = app, pg_temp as $$
  with m as (update app.abonnes x set statut = 'desinscrit', desinscrit_le = now(), profil = '{}'::jsonb
    where x.id = p_id and x.espace = app.espace() and x.espace <> 'chercheurs' and x.statut <> 'desinscrit' returning 1)
  select exists (select 1 from m)
$$;

-- Effacement complet, tout de suite (historique des envois compris, par cascade).
create or replace function app.abonne_effacer(p_id uuid)
returns boolean language sql security definer set search_path = app, pg_temp as $$
  with m as (delete from app.abonnes x where x.id = p_id and x.espace = app.espace() and x.espace <> 'chercheurs' returning 1)
  select exists (select 1 from m)
$$;

revoke all on function app.abonne_demander(text, jsonb), app.abonne_confirmer(uuid), app.abonne_lire(uuid),
  app.abonne_profil(uuid, jsonb), app.abonne_desinscrire(uuid), app.abonne_effacer(uuid) from public;
grant execute on function app.abonne_demander(text, jsonb), app.abonne_confirmer(uuid), app.abonne_lire(uuid),
  app.abonne_profil(uuid, jsonb), app.abonne_desinscrire(uuid), app.abonne_effacer(uuid) to role_app;
