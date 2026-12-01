-- 034 (01/12/2026) : le mail de la semaine trie avec le même code que le site, donc lit aussi les empreintes (032).
-- Sans ce droit, chaque envoi échouait (« permission denied for table empreintes ») : 0 mail sur 12 le 01/12.
grant select on app.empreintes to role_envoi;
