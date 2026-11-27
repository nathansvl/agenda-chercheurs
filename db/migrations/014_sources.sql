-- 014 : registre des sources (pages d'agenda) pour ne jamais relire ni faire relire par l'IA une page qui n'a pas changé.
create table if not exists app.sources (
  url              text primary key,
  nom              text not null default '',
  zone             text not null default '',
  decouverte_le    timestamptz not null default now(),
  decouverte_par   text not null default '',          -- 'manuel', 'recherche-web', 'signalement'
  lue_le           timestamptz,                        -- dernière lecture par le programme (sans IA)
  modifiee_le      timestamptz,                        -- dernière fois que le contenu a changé
  analysee_le      timestamptz,                        -- dernière extraction par l'IA (seulement après un changement)
  empreinte        text not null default '',           -- sha256 du texte principal
  etag             text not null default '',
  last_modified    text not null default '',
  intervalle_jours integer not null default 7,         -- 7, 14 puis 28 jours si la page ne bouge pas
  inchangee_fois   integer not null default 0,
  echecs           integer not null default 0,
  evenements_trouves integer not null default 0,
  actif            boolean not null default true
);
grant select, insert, update on app.sources to role_collecte;
-- Les événements gardent la page d'où ils viennent, pour ne jamais les revérifier sans raison.
alter table app.evenements add column if not exists source_url text not null default '';
alter table app.evenements add column if not exists verifie_par text not null default '';  -- 'opus', 'calenda', 'ancien-agenda'
