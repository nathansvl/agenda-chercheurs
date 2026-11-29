-- 022 : l'abonnement peut contenir tout l'agenda (P4, test en personas du 29/11/2026), pas seulement « J'y vais » et
-- « Ça m'intéresse ». Le site retrouve la personne par le haché de son jeton pour calculer son tri, rien de plus.
create or replace function app.utilisateur_par_jeton(h text) returns text
  language sql stable security definer set search_path = app, public
  as $$ select user_id from app.jetons_agenda where jeton_hash = h $$;
revoke all on function app.utilisateur_par_jeton(text) from public;
grant execute on function app.utilisateur_par_jeton(text) to role_app;
