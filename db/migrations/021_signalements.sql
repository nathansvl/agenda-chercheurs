-- 021 : les signalements sont enfin traités (avant le 29/11/2026, ils restaient « à vérifier » sans que rien ne les lise).
-- Un signalement est un événement ou tout un agenda ; la collecte hebdomadaire les verse dans les sources relues
-- (extraction par l'IA, relecture par Opus avant publication). Elle ne lit que le lien et la note, jamais qui a signalé.
alter table app.signalements add column if not exists genre text not null default 'evenement' check (genre in ('evenement', 'source'));
grant select (id, lien, note, genre, statut, cree_le), update (statut) on app.signalements to role_collecte;
drop policy if exists collecte_lire on app.signalements;
drop policy if exists collecte_maj on app.signalements;
create policy collecte_lire on app.signalements for select to role_collecte using (true);
create policy collecte_maj on app.signalements for update to role_collecte using (true) with check (true);
