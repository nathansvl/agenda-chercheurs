-- 030 (30/11/2026, U6) : le mail de la semaine réserve la semaine avant d'envoyer, et rend la réservation si l'envoi échoue.
-- Le rôle d'envoi doit donc pouvoir effacer sa propre ligne de la semaine (rien d'autre ne change).
grant delete on app.envois to role_envoi;
drop policy if exists envoi_effacer on app.envois;
create policy envoi_effacer on app.envois for delete to role_envoi using (true);
