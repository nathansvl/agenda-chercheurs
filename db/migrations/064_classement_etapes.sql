-- 064 (15/12/2026, passe à l'aveugle C2, constat E1) : la première liste après l'accueil était le tri par règles, montré
-- 25 à 44 s avant le classement par Opus ; 5 testeurs sur 7 ont jugé le site sur ce bruit. Désormais l'agenda attend le
-- classement derrière un écran qui dit ce qui se fait, étape par étape, avec les vrais chiffres. Pour qu'aucune étape ne
-- soit cochée par un simple minuteur, le classement écrit où il en est dans sa demande :
--   etape   : 'lecture' (demande réservée, lecture des événements et du profil), 'classement' (présélection faite, appel
--             au modèle en cours) ; la fin reste etat = 'fait' ou 'echec' ;
--   details : chiffres de l'étape, sans rien de personnel ({ "lus": 9400, "candidats": 600 }) ;
--   prevenir: la personne a demandé un mail quand la sélection est prête (attente de plus d'une minute).
-- Écriture par trois fonctions bornées (security definer), jamais en direct, comme 038.
-- Rejouable sans erreur. Retour arrière : supprimer les trois colonnes et les deux fonctions (rien d'autre n'en dépend).
alter table app.classements_demandes add column if not exists etape text;
alter table app.classements_demandes add column if not exists details jsonb;
alter table app.classements_demandes add column if not exists prevenir boolean not null default false;

create or replace function app.classement_etape(p_etape text, p_details jsonb) returns void
  language plpgsql volatile security definer set search_path = app, public as $$
begin
  if p_etape not in ('lecture', 'classement') then raise exception 'étape inconnue'; end if;
  if p_details is not null and (jsonb_typeof(p_details) <> 'object' or length(p_details::text) > 400) then raise exception 'détails hors bornes'; end if;
  update app.classements_demandes set etape = p_etape, details = p_details where user_id = app.moi() and espace = app.espace() and etat = 'en_cours';
end $$;

-- Demande d'un mail à la fin du classement en cours (sans effet s'il n'y en a pas) ; renvoie vrai si elle est notée.
create or replace function app.classement_prevenir() returns boolean
  language plpgsql volatile security definer set search_path = app, public as $$
declare n integer;
begin
  update app.classements_demandes set prevenir = true where user_id = app.moi() and espace = app.espace() and etat = 'en_cours';
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- Le mail parti (ou le classement en échec), la demande est remise à faux. La réservation (049, inchangée) ne touche pas
-- à ces colonnes : le classement écrit 'lecture' juste après avoir réservé, ce qui efface l'étape d'une demande précédente.
create or replace function app.classement_prevenu() returns void
  language plpgsql volatile security definer set search_path = app, public as $$
begin
  update app.classements_demandes set prevenir = false where user_id = app.moi() and espace = app.espace();
end $$;

revoke all on function app.classement_etape(text, jsonb), app.classement_prevenir(), app.classement_prevenu() from public;
grant execute on function app.classement_etape(text, jsonb), app.classement_prevenir(), app.classement_prevenu() to role_app;
