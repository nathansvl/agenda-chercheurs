-- 041 (02/12/2026, passe 8, P8-03, accord de Nathan) : laboratoire ou établissement et poste, facultatifs, jusqu'à 3 de
-- chaque, et le référentiel des structures pour les proposer en tapant le début (RNSR complet, principaux établissements
-- du supérieur, organismes de tutelle ; rempli par collecte/structures.mjs depuis les données ouvertes du ministère).
--  - app.profils.labos : [{ "libelle": "CERCRID, Saint-Étienne", "id": "rnsr:200..." }] ; id absent pour une saisie libre,
--    gardée telle quelle (à rapprocher plus tard).
--  - app.profils.postes : codes de src/data/postes.json (« doctorant », « mcf »…) ou texte libre.
--  - app.structures : lue par le site (autocomplétion, rapprochement des événements) ; cle = sigle, nom, ville, tutelles
--    et numéros sans accents ni majuscules, entre espaces (recherche par début de mot, index trigramme).
-- Ce qui part chez Anthropic s'allonge : laboratoire et poste (phrase de confidentialité, 5 langues).
-- Rejouable, sans effet sur une version du site qui ne connaît pas ces colonnes. Retour arrière :
-- `alter table app.profils drop column labos, drop column postes; drop table app.structures;`.
alter table app.profils add column if not exists labos jsonb not null default '[]'::jsonb;
alter table app.profils add column if not exists postes text[] not null default '{}';
create table if not exists app.structures (
  id        text primary key,
  genre     text not null check (genre in ('labo', 'etab', 'organisme')),
  sigle     text not null default '',
  nom       text not null,
  ville     text not null default '',
  tutelles  text[] not null default '{}',
  numeros   text[] not null default '{}',
  domaines  text[] not null default '{}',
  site      text not null default '',
  cle       text not null,
  maj_le    timestamptz not null default now()
);
create index if not exists structures_cle_trgm on app.structures using gin (cle gin_trgm_ops);
grant select on app.structures to role_app, role_envoi;
