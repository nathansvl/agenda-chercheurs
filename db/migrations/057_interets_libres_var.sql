-- 057 (11/12/2026) : intérêts libres du Var jugés par Opus dès la saisie, mis en commun (choix de Nathan, accueil O3).
-- Un texte tapé à l'accueil (« Brassens », « kitesurf ») qui n'est pas dans le catalogue est jugé une fois contre une
-- soixantaine de sorties présélectionnées (src/lib/var-libres.ts), en tâche de fond. Le résultat sert à tous ceux qui tapent
-- le même texte : la clé est le texte normalisé de l'intérêt, rien de personnel (ni compte, ni cookie, ni IP gardée en clair).
-- Plafond : celui du Var (40 $ par mois, 056), poste « var-libres ». Limites : 15 textes nouveaux par bloc d'IP et par jour,
-- 300 pour tout le site par jour. Rejouable. Retour arrière : drop table app.libres_var, app.libres_var_limites cascade
-- (le site garde le rapprochement par les mots).
create table if not exists app.libres_var (
  cle         text primary key check (char_length(cle) between 2 and 60),  -- texte normalisé (minuscules, sans accents)
  texte       text not null check (char_length(texte) <= 60),             -- texte tel que tapé la première fois
  etat        text not null default 'attente' check (etat in ('attente', 'fait', 'echec')),
  resultats   jsonb not null default '[]'::jsonb,                          -- [[id de la sortie, P|V, raison], ...] (H non gardé)
  n_candidats integer not null default 0,
  modele      text not null default '',
  cout_usd    numeric not null default 0,
  essais      integer not null default 0,
  demande_le  timestamptz not null default now(),
  juge_le     timestamptz,
  espace      text not null default 'var' check (espace = 'var')
);
create index if not exists libres_var_juge_le on app.libres_var (juge_le);
create table if not exists app.libres_var_limites (
  bloc text not null,              -- empreinte du bloc d'IP (/24 ou /64), jamais l'adresse
  jour date not null default current_date,
  n    integer not null default 0,
  primary key (bloc, jour)
);
alter table app.libres_var enable row level security;
alter table app.libres_var_limites enable row level security;
revoke all on app.libres_var, app.libres_var_limites from public;
-- La collecte relit les jugements faits pour l'instantané (collecte/instantane.ts).
drop policy if exists collecte_lit on app.libres_var;
create policy collecte_lit on app.libres_var for select to role_collecte using (true);
grant select on app.libres_var to role_collecte;

-- Le site ne touche aux tables que par ces fonctions.
create or replace function app.libre_var_lire(p_cle text) returns jsonb
  language sql stable security definer set search_path = app, public
  as $$ select jsonb_build_object('etat', etat, 'resultats', resultats) from app.libres_var where cle = p_cle $$;

-- 'deja' (fait, ou en cours depuis moins de 10 min), 'limite', 'plafond', ou 'ok' (réservé : à juger maintenant).
create or replace function app.libre_var_reserver(p_cle text, p_texte text, p_bloc text) returns text
language plpgsql security definer set search_path = app, public as $$
declare l app.libres_var; n_bloc int; n_jour int;
begin
  if app.espace() <> 'var' then return 'limite'; end if;
  select * into l from app.libres_var where cle = p_cle for update;
  if found and (l.etat = 'fait' or (l.etat = 'attente' and l.demande_le > now() - interval '10 minutes') or l.essais >= 3) then return 'deja'; end if;
  if random() < 0.02 then delete from app.libres_var_limites where jour < current_date - 2; end if;
  select coalesce(sum(n), 0) into n_jour from app.libres_var_limites where jour = current_date;
  select coalesce(n, 0) into n_bloc from app.libres_var_limites where bloc = p_bloc and jour = current_date;
  if coalesce(n_bloc, 0) >= 15 or n_jour >= 300 then return 'limite'; end if;
  if not app.budget_site_ok() then return 'plafond'; end if;
  insert into app.libres_var_limites (bloc, jour, n) values (p_bloc, current_date, 1)
    on conflict (bloc, jour) do update set n = app.libres_var_limites.n + 1;
  insert into app.libres_var (cle, texte, essais) values (p_cle, left(p_texte, 60), 1)
    on conflict (cle) do update set etat = 'attente', demande_le = now(), essais = app.libres_var.essais + 1;
  return 'ok';
end $$;

create or replace function app.libre_var_enregistrer(p_cle text, p_resultats jsonb, p_n int, p_modele text, p_cout numeric) returns void
language plpgsql security definer set search_path = app, public as $$
begin
  update app.libres_var set etat = 'fait', resultats = p_resultats, n_candidats = p_n, modele = left(p_modele, 40),
    cout_usd = cout_usd + least(greatest(p_cout, 0), 0.5), juge_le = now() where cle = p_cle;
  insert into app.depenses_ia (poste, cout_usd, espace) select app.poste_espace('var-libres'), least(greatest(p_cout, 0), 0.5), 'var' where p_cout > 0;
end $$;

create or replace function app.libre_var_echec(p_cle text, p_cout numeric) returns void
language plpgsql security definer set search_path = app, public as $$
begin
  update app.libres_var set etat = 'echec' where cle = p_cle;
  insert into app.depenses_ia (poste, cout_usd, espace) select app.poste_espace('var-libres'), least(greatest(p_cout, 0), 0.5), 'var' where p_cout > 0;
end $$;

revoke all on function app.libre_var_lire(text), app.libre_var_reserver(text, text, text), app.libre_var_enregistrer(text, jsonb, int, text, numeric), app.libre_var_echec(text, numeric) from public;
grant execute on function app.libre_var_lire(text), app.libre_var_reserver(text, text, text), app.libre_var_enregistrer(text, jsonb, int, text, numeric), app.libre_var_echec(text, numeric) to role_app;
