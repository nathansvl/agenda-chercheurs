-- 008 : jour du mail hebdomadaire, choisi par la personne (1 = lundi ... 7 = dimanche).
alter table app.profils add column if not exists jour_mail smallint not null default 1 check (jour_mail between 1 and 7);
