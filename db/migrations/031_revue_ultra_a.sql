-- 031 (30/11/2026) : corrections de la revue ultra, partie a. Rejouable sans erreur ni perte.

-- UA4 : un code de connexion est lié à l'appareil qui l'a demandé (cookie). Sans ce cookie, un essai ne touche pas la ligne :
-- un inconnu qui connaît l'adresse d'un chercheur ne peut plus effacer son code à coups de faux codes.
alter table auth.codes_connexion add column if not exists appareil_hash text;

-- UA9 : la purge des limites ne tourne plus à chaque appel (une fois sur cinquante environ) et ne prend que des lignes
-- libres, pour ne jamais faire attendre une autre limite du site, connexion comprise.
create or replace function app.autoriser(cle text, maxi integer, fenetre interval) returns boolean
  language plpgsql volatile security definer set search_path = app, public
  as $$
  begin
    perform pg_advisory_xact_lock(hashtextextended('app.autoriser:' || autoriser.cle, 0));
    if random() < 0.02 then
      delete from app.limites where ctid in (select ctid from app.limites where le < now() - interval '1 day' limit 500 for update skip locked);
    end if;
    if (select count(*) from app.limites l where l.cle = autoriser.cle and l.le > now() - fenetre) >= maxi then return false; end if;
    insert into app.limites (cle) values (autoriser.cle);
    return true;
  end $$;
revoke all on function app.autoriser(text, integer, interval) from public;
grant execute on function app.autoriser(text, integer, interval) to role_app;

-- UA8 : les appels à l'IA faits par le site (traduction des sujets) entrent dans le plafond mensuel commun et sont notés
-- dans app.depenses_ia. role_app n'a aucun accès direct à la table : seulement ces deux fonctions, bornées.
create or replace function app.budget_site_ok() returns boolean
-- 02/12/2026 : plafond porté de 50 à 60 $ par mois (décision de Nathan, classement par Opus) ; 037 le repose sur la base existante.
  language sql stable security definer set search_path = app, public
  as $$ select coalesce(sum(cout_usd), 0) < 60 from app.depenses_ia where le >= date_trunc('month', now()) $$;
create or replace function app.noter_depense_site(cout numeric) returns void
  language sql volatile security definer set search_path = app, public
  as $$ insert into app.depenses_ia (poste, cout_usd) select 'site-sujets', least(greatest(cout, 0), 0.5) where cout > 0 $$;
revoke all on function app.budget_site_ok() from public;
revoke all on function app.noter_depense_site(numeric) from public;
grant execute on function app.budget_site_ok(), app.noter_depense_site(numeric) to role_app;

-- UA10 : un sujet dont la traduction échoue n'est plus repayé sans fin : 3 essais au plus, réservés avant l'appel.
alter table app.mots_cles add column if not exists traduction_essais integer not null default 0;
