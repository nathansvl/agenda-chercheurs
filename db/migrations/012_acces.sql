-- 012 : prix, jauge et visio, recopiés de la source (citation exacte vérifiée), jamais déduits.
alter table app.evenements add column if not exists texte_source text not null default '';  -- texte de la page, jamais affiché
alter table app.evenements add column if not exists prix text not null default '';          -- citation exacte de la source
alter table app.evenements add column if not exists gratuit boolean;                         -- null : inconnu
alter table app.evenements add column if not exists jauge text not null default '';         -- citation exacte de la source
alter table app.evenements add column if not exists visio boolean;                           -- null : inconnu ; true : en ligne aussi
alter table app.evenements add column if not exists visio_citation text not null default '';
alter table app.evenements add column if not exists acces_lu_le timestamptz;
