-- 066 (21/12/2026, passe à l'aveugle C2, constats E6 et E13). Rejouable, n'efface rien (ajouts seulement).
--
-- E6 : faits pratiques d'une fiche relevés par règles dans le texte de la page source (collecte/faits.ts,
-- src/lib/faits-pratiques.ts) : horaire, inscription (obligatoire, conseillée, libre) et son lien, prix, lien de visio et,
-- pour un appel, date et lieu de la journée. Gardés à part des colonnes de la source, que l'import réécrit à chaque passage :
--   faits          : objet JSON, clés absentes quand la source n'en dit rien ;
--   faits_lus_le   : date de la lecture (null : à lire).
-- Le site les fusionne à la lecture (src/lib/tri.ts, chargerEvenements) : l'heure et le prix de la source l'emportent toujours.
--
-- E13 : doublons d'un même événement venus de deux sources (ou de deux identifiants d'une même source). La fiche en trop est
-- masquée (masque = true) et nomme celle qui la remplace (doublon_de). Retour arrière :
--   update app.evenements set masque = false, doublon_de = '' where doublon_de <> '';
-- Les enregistrements et retours des personnes passent à la fiche gardée (app.reporter_avis), sans jamais exposer qui.
-- Avant la migration, rien ne casse : le site et les tâches ne lisent ces colonnes que si elles existent.
alter table app.evenements add column if not exists faits jsonb;
alter table app.evenements add column if not exists faits_lus_le timestamptz;
alter table app.evenements add column if not exists doublon_de text not null default '';
create index if not exists evenements_faits_a_lire on app.evenements (date_debut) where faits_lus_le is null;

create or replace function app.reporter_avis(de text, vers text) returns integer
  language plpgsql volatile security definer set search_path = app, public
  as $$
  declare n integer := 0; k integer;
  begin
    if de = vers or not exists (select 1 from app.evenements where id = vers) then return 0; end if;
    insert into app.avis (user_id, evenement_id, valeur, le, espace)
      select user_id, vers, valeur, le, espace from app.avis where evenement_id = de
      on conflict do nothing;
    get diagnostics k = row_count; n := n + k;
    insert into app.gouts (user_id, evenement_id, sens, titre, le, espace)
      select user_id, vers, sens, titre, le, espace from app.gouts where evenement_id = de
      on conflict do nothing;
    get diagnostics k = row_count; n := n + k;
    return n;
  end $$;
revoke all on function app.reporter_avis(text, text) from public;
grant execute on function app.reporter_avis(text, text) to role_collecte;
