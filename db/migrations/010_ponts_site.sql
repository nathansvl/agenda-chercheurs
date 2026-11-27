-- 010 : le site ajoute les ponts calculés par Sonnet 5.5 à l'enregistrement d'un profil (textes du modèle, jamais d'un utilisateur).
grant insert on app.ponts to role_app;
grant usage on sequence app.ponts_id_seq to role_app;
