-- 013 : format préféré (sur place, en visio, les deux) : filtre durable du profil.
alter table app.profils add column if not exists format text not null default 'les_deux' check (format in ('sur_place','visio','les_deux'));
