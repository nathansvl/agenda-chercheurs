-- 025 : code à 6 chiffres dans le mail de connexion (30/11/2026, choix de Nathan) : qui s'est inscrit sur téléphone peut se
-- connecter sur un ordinateur en tapant le code, sans ouvrir le lien sur le bon appareil. Le code mène au même lien de
-- connexion, gardé chiffré (AES-GCM, clé tirée du secret de Better Auth) ; adresse et code ne sont gardés que hachés.
create table if not exists auth.codes_connexion (
  email_hash text primary key,
  code_hash text not null,
  lien_chiffre text not null,
  expire_le timestamptz not null
);
grant select, insert, update, delete on auth.codes_connexion to role_auth;
