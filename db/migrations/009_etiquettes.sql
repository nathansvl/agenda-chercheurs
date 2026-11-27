-- 009 : tri par étiquettes (sujets et événements traduits par Sonnet 5.5), séances des séminaires, limite d'envoi des liens.
alter table app.evenements add column if not exists etiquettes text[] not null default '{}';
alter table app.evenements add column if not exists etiquete_le timestamptz;
alter table app.evenements add column if not exists seances date[] not null default '{}';
alter table app.mots_cles add column if not exists expansions text[] not null default '{}';

-- Limite d'envoi des liens de connexion par adresse (S7) : la clé est un haché, jamais l'adresse en clair.
create table if not exists app.limites (cle text not null, le timestamptz not null default now());
create index if not exists limites_cle on app.limites (cle, le);
alter table app.limites enable row level security;
alter table app.limites force row level security;
create or replace function app.autoriser(cle text, maxi integer, fenetre interval) returns boolean
  language plpgsql volatile security definer set search_path = app, public
  as $$
  begin
    delete from app.limites where le < now() - interval '1 day';
    if (select count(*) from app.limites l where l.cle = autoriser.cle and l.le > now() - fenetre) >= maxi then return false; end if;
    insert into app.limites (cle) values (autoriser.cle);
    return true;
  end $$;
revoke all on function app.autoriser(text, integer, interval) from public;
grant execute on function app.autoriser(text, integer, interval) to role_app;
