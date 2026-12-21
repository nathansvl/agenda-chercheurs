-- 21/12/2026 : décision de Nathan (QCM) : plafond IA des chercheurs atteint le 18/12 (99,04 $ sur 100 $ ; classement 11,02 $
-- sur 12 $). Rallonge de 30 $ pour décembre 2026 seulement, retour à 100 $ le 1er janvier. Dont 15 $ réservés à la hausse du
-- plafond du classement (nouveaux inscrits classés par Opus), le reste pour les jugements quotidiens (Haiku) et les autres tâches.
-- Une rallonge est datée par mois : elle ne s'applique qu'au mois indiqué et s'éteint d'elle-même. Les fonctions de la base
-- (plafond_ia_total, plafond_classement, donc classement_reserver et budget_site_ok) et collecte/budget.mjs la lisent.

create table if not exists app.rallonges_ia (
  mois           date primary key,                 -- premier jour du mois concerné
  usd            numeric(10, 2) not null,          -- ajouté au plafond commun des chercheurs
  classement_usd numeric(10, 2) not null default 0, -- ajouté au plafond du classement (compris dans usd)
  motif          text not null,
  decide_le      timestamptz not null default now()
);

insert into app.rallonges_ia (mois, usd, classement_usd, motif)
values ('2026-12-01', 30, 15, 'Plafond atteint le 18/12 ; rallonge de décembre décidée par Nathan le 21/12/2026')
on conflict (mois) do nothing;

create or replace function app.plafond_ia_total() returns numeric
language sql stable security definer set search_path = app, public as $$
  select 100::numeric + coalesce((select usd from app.rallonges_ia where mois = date_trunc('month', now() at time zone 'Europe/Paris')::date), 0)
$$;

create or replace function app.plafond_classement() returns numeric
language sql stable security definer set search_path = app, public as $$
  select least(app.plafond_ia_total(), greatest(10::numeric, 1::numeric * app.inscrits_reels_actifs())
    + coalesce((select classement_usd from app.rallonges_ia where mois = date_trunc('month', now() at time zone 'Europe/Paris')::date), 0))
$$;

revoke all on table app.rallonges_ia from public;
grant select on table app.rallonges_ia to role_app, role_collecte, role_envoi, role_suivi;
