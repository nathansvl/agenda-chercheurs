-- 055 (10/12/2026) : jugement de pertinence par IA des sorties du Var, mis en commun (P1 de la passe 2 à l'aveugle du Var :
-- l'ordre par mots faisait remonter une raclette pour « Soirées », une crèche « Bastide Marin » pour la mer). Même méthode
-- que les chercheurs (036) : pour chaque paire (centre d'intérêt du catalogue du Var, sortie) présélectionnée par les règles
-- élargies, un modèle dit « pour vous » (P), « voisin » (V) ou « sans rapport » (H), avec une raison courte.
-- Rien de personnel : l'intérêt est une CLÉ DU CATALOGUE (code de src/data/var-thematiques.json, « musique.electro »),
-- jamais un profil ; le même jugement sert à tous ceux qui ont coché cet intérêt. Les profils du Var restent dans le cookie
-- du navigateur (rien en base).
-- Écrit par collecte/var-juger.ts (role_collecte, espace « var »), lu par collecte/instantane.ts (ESPACE=var), qui embarque
-- les jugements dans l'instantané du Var : le site ne lit jamais cette table.
-- À APPLIQUER par Nathan. Avant : la tâche quotidienne et l'instantané voient que la table manque et ne font rien.
-- Après : remplir avec la première passe faite sur le forfait Max :
--   ESPACE=var npx tsx collecte/var-juger.ts --importer-memo travail/var-jugements-memo.json
-- puis instantane.yml (ou collecte-var) pour embarquer les jugements.
-- Rejouable. Retour arrière : `drop table app.jugements_var;` (le tri retombe sur les règles), ou VAR_JUGEMENTS=off sur Vercel.
create table if not exists app.jugements_var (
  interet      text not null,                      -- code du catalogue des intérêts du Var
  evenement_id text not null,
  verdict      text not null check (verdict in ('pertinent', 'voisin', 'hors_sujet')),
  raison       text not null default '' check (char_length(raison) <= 160),
  modele       text not null,
  juge_le      timestamptz not null default now(),
  espace       text not null default app.espace() references app.espaces(espace),
  primary key (interet, evenement_id)
);
create index if not exists jugements_var_juge_le on app.jugements_var (juge_le);
create index if not exists jugements_var_evenement on app.jugements_var (evenement_id);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'jugements_var_espace') then
    alter table app.jugements_var add constraint jugements_var_espace check (espace = 'var');
  end if;
end $$;
-- Cloisonnement (049) : seule la tâche de collecte de l'espace var lit et écrit ; ni le site ni le mail n'y touchent
-- (ils lisent l'instantané).
alter table app.jugements_var enable row level security;
drop policy if exists collecte_tout on app.jugements_var;
create policy collecte_tout on app.jugements_var for all to role_collecte using (espace = app.espace()) with check (espace = app.espace());
revoke all on app.jugements_var from public;
grant select, insert, update, delete on app.jugements_var to role_collecte;
