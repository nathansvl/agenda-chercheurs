-- 026 : limites de la connexion par code (30/11/2026, revue R01, R05, R07, R22, R44). Rejouable sans erreur ni perte.

-- R01 : app.autoriser comptait puis insérait sans verrou. Des appels simultanés sur la même clé voyaient tous
-- « moins de maxi » et passaient. Un verrou consultatif propre à la clé, tenu jusqu'à la fin de la transaction,
-- fait passer les appels d'une même clé l'un après l'autre ; les clés différentes ne s'attendent pas.
-- R44 : la purge des lignes de plus d'un jour lisait toute la table (le seul index commençait par cle).
create index if not exists limites_le on app.limites (le);

create or replace function app.autoriser(cle text, maxi integer, fenetre interval) returns boolean
  language plpgsql volatile security definer set search_path = app, public
  as $$
  begin
    perform pg_advisory_xact_lock(hashtextextended('app.autoriser:' || autoriser.cle, 0));
    delete from app.limites where le < now() - interval '1 day';
    if (select count(*) from app.limites l where l.cle = autoriser.cle and l.le > now() - fenetre) >= maxi then return false; end if;
    insert into app.limites (cle) values (autoriser.cle);
    return true;
  end $$;
revoke all on function app.autoriser(text, integer, interval) from public;
grant execute on function app.autoriser(text, integer, interval) to role_app;

-- R01 : les échecs sont comptés sur la ligne du code elle-même ; le code est effacé au 5e échec (code-connexion.ts).
alter table auth.codes_connexion add column if not exists echecs integer not null default 0;

-- R22 : purge des codes expirés (faite aussi à chaque création de code) et index pour la faire sans tout lire.
create index if not exists codes_connexion_expire on auth.codes_connexion (expire_le);
delete from auth.codes_connexion where expire_le < now();
