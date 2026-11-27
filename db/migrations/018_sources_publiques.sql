-- 018 : liste publique des sources lues (transparence) ; aucune donnée personnelle.
create or replace view app.sources_publiques as select nom, url, zone, decouverte_par, lue_le from app.sources where actif;
grant select on app.sources_publiques to role_app;
