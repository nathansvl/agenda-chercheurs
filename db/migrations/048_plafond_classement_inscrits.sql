-- 08/12/2026 : décision de Nathan : le plafond du classement par Opus (famille « classement », poste « classement-profil »)
-- suit le nombre d'inscrits réels actifs : 1 $ par inscrit et par mois, 10 $ au moins, et jamais plus que le plafond commun
-- (100 $, inchangé, garde-fou final). Mesure du 07/12 : environ 0,98 $ par profil et par mois à 600 candidats ; le plafond
-- fixe de 10 $ ne tenait que jusqu'à une dizaine d'inscrits.
-- Une seule source pour tout le dépôt : ces fonctions. collecte/budget.mjs (donc envoi/classer.ts) les lit, et
-- app.classement_reserver (classement direct par le site, 038) et app.budget_site_ok (traduction des sujets, 044) aussi.
--
-- « Inscrit réel actif » (app.inscrits_reels_actifs) :
--  1. pas un compte de test : même règle que src/lib/rapport-usage.ts (estTest) : adresse @exemple.org, @example.org (ou
--     .com, .fr), partie locale qui commence par « pas » (passes à l'aveugle) ou contient « qa » (vérifications) ;
--     le compte de Nathan compte comme un inscrit (il est classé comme les autres) ;
--  2. accueil fini, et au moins un sujet ou une personne suivie (sans eux, aucun classement ni mail ne part : il ne coûte rien) ;
--  3. il reçoit le mail de la semaine, ou il a ouvert l'agenda dans les 60 derniers jours.
-- Seuils d'arrêt du classement direct, relatifs (marge pour un dernier classement de 0,46 $) : 95 % du plafond du classement
-- (9,5 sur 10, comme 047) et 99,5 % du plafond commun (99,5 sur 100).

create or replace function app.est_compte_test(p_email text) returns boolean
language sql immutable as $$
  select coalesce(p_email ~* '@(exemple|example)[.](org|com|fr)$' or split_part(p_email, '@', 1) ~* '^pas'
    or split_part(p_email, '@', 1) ~* 'qa', true)
$$;

create or replace function app.plafond_ia_total() returns numeric
language sql immutable as $$ select 100::numeric $$;

create or replace function app.inscrits_reels_actifs() returns integer
language sql stable security definer set search_path = app, public as $$
  select count(*)::int from auth."user" u join app.profils p on p.user_id = u.id
  where not app.est_compte_test(u.email) and p.onboarding_fini
    and (exists (select 1 from app.mots_cles m where m.user_id = u.id and m.liste = 'privilegier')
      or exists (select 1 from app.personnes n where n.user_id = u.id and n.sens = 'suivre'))
    and (p.recevoir_mail or p.vu_agenda_le >= now() - interval '60 days')
$$;

create or replace function app.plafond_classement() returns numeric
language sql stable security definer set search_path = app, public as $$
  select least(app.plafond_ia_total(), greatest(10::numeric, 1::numeric * app.inscrits_reels_actifs()))
$$;

revoke all on function app.inscrits_reels_actifs(), app.plafond_classement() from public;
grant execute on function app.inscrits_reels_actifs(), app.plafond_classement() to role_app, role_collecte, role_envoi, role_suivi;
grant execute on function app.est_compte_test(text), app.plafond_ia_total() to role_app, role_collecte, role_envoi, role_suivi;

-- Les deux fonctions qui portaient les plafonds en dur sont réécrites à partir de leur définition actuelle (comme 044, 047) ;
-- rejouable : sans effet si elles appellent déjà les fonctions ci-dessus.
do $$
declare def text;
begin
  select pg_get_functiondef('app.classement_reserver(text, boolean)'::regprocedure) into def;
  if position('total >= 99.5 or classement >= 9.5' in def) > 0 then
    execute replace(def, 'total >= 99.5 or classement >= 9.5',
      'total >= 0.995 * app.plafond_ia_total() or classement >= 0.95 * app.plafond_classement()');
  elsif position('app.plafond_classement()' in def) = 0 then
    raise exception 'classement_reserver : seuils 99.5 et 9.5 introuvables';
  end if;
  select pg_get_functiondef('app.budget_site_ok()'::regprocedure) into def;
  if position('< 100 ' in def) > 0 then
    execute replace(def, '< 100 ', '< app.plafond_ia_total() ');
  elsif position('app.plafond_ia_total()' in def) = 0 then
    raise exception 'budget_site_ok : seuil 100 introuvable';
  end if;
end $$;
