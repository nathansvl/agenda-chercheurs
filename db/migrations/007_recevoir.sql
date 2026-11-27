-- 007 : la personne choisit de recevoir ou non le mail du lundi.
alter table app.profils add column if not exists recevoir_mail boolean not null default true;
