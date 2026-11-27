-- 015 : texte de la dernière lecture, pour n'envoyer à l'IA que les lignes ajoutées.
alter table app.sources add column if not exists texte text not null default '';
