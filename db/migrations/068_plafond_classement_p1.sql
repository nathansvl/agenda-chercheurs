-- 068 (28/12/2026, décision de Nathan) : P1 (Opus note les 600 candidats de chaque profil) allumé en lot une semaine sur deux
-- (envoi/classer.ts, src/lib/calendrier-classement.ts). Coût mesuré : 0,54 $ par profil et par lot, estimé 0,60 $ au départ
-- du lot. Un mois compte deux lots P1, parfois trois (janvier 2027 : dimanches 3, 17 et 31), plus les appels directs des
-- profils modifiés (ancien classement, 0,46 $). Trois lots demandent 3 x 0,60 = 1,80 $ par inscrit avant les directs :
-- le plafond du classement passe de 1 $ à 2 $ par inscrit réel actif et par mois, 10 $ au moins, toujours borné par le
-- plafond commun (100 $, inchangé) et augmenté de la rallonge datée du mois (065).
-- Le nouveau taux ne vaut qu'à partir du 1er janvier 2027 (premier lot P1 le 3) : décembre 2026 garde 1 $ par inscrit, il ne
-- reste qu'environ 20 $ de crédit jusque-là.
-- Rejouable. Retour arrière : la même fonction avec 1::numeric (065).
create or replace function app.plafond_classement() returns numeric
language sql stable security definer set search_path = app, public as $$
  select least(app.plafond_ia_total(), greatest(10::numeric, (case when now() >= timestamptz '2027-01-01 00:00 Europe/Paris' then 2 else 1 end)::numeric * app.inscrits_reels_actifs())
    + coalesce((select classement_usd from app.rallonges_ia where mois = date_trunc('month', now() at time zone 'Europe/Paris')::date), 0))
$$;
revoke all on function app.plafond_classement() from public;
grant execute on function app.plafond_classement() to role_app, role_collecte, role_envoi, role_suivi;
