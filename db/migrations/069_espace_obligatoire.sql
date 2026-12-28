-- 069 (28/12/2026) : étanchéité stricte des espaces, décision de Nathan (audit cadrage/audit-organisation-28-12.md, F1 et F3).
--
-- 1. Plus de repli silencieux sur « chercheurs ». Depuis 049, app.espace() valait 'chercheurs' quand le réglage app.espace
--    manquait : une tâche, un script ou une lecture qui oubliait l'espace lisait et écrivait chez les chercheurs. Désormais
--    il lève une erreur claire. Les règles par ligne (espace = app.espace()) et les valeurs par défaut des colonnes
--    `espace` (default app.espace()) échouent donc fermé : sans espace, ni lecture ni écriture.
--    Le site pose l'espace du nom d'hôte dans chaque transaction (src/lib/db.ts) ; les tâches celui de la variable ESPACE
--    (collecte/espace-tache.mjs). Un espace inconnu (« loire » avant sa création) ne lit rien et ne peut rien écrire :
--    la clé étrangère vers app.espaces refuse la ligne.
--    La fonction reste en SQL simple, intégrable au plan : l'erreur n'est levée que par le second membre de coalesce,
--    évalué seulement quand le réglage manque. Aucun coût sur les 23 000 lignes lues par les règles.
--
-- 2. Purge des empreintes bornée à l'espace de la tâche (F3). app.empreintes n'a pas de colonne espace ; la purge de
--    collecte/empreintes/calculer.mjs lisait evenements sous les règles par ligne, donc ne voyait que l'espace de la tâche :
--    pour ESPACE=var, elle aurait effacé les 19 439 empreintes des chercheurs (mesuré à blanc le 28/12). Elle passe par
--    cette fonction, qui voit tous les événements et ne retire que les empreintes de l'espace courant :
--    - événement de l'espace courant passé depuis plus de 30 jours ;
--    - événement retiré de la base dont l'identifiant est celui de l'espace courant (préfixe « <espace>- » hors chercheurs,
--      contrainte evenements_prefixe_espace de 051 ; chez les chercheurs, aucun préfixe d'un autre espace).
--
-- Ne réécrit aucune ligne : deux fonctions remplacées ou créées, un droit accordé. Rejouable.

create or replace function app.espace_absent() returns text
  language plpgsql stable parallel safe
  as $$
begin
  raise exception 'app.espace absent : la requête ou la tâche doit poser son espace (ESPACE=chercheurs ou ESPACE=var, ou set_config(''app.espace'', …)). Rien n''a été lu ni écrit.'
    using errcode = '22023', hint = 'Étanchéité stricte des espaces (069, 28/12/2026) : plus de repli sur « chercheurs ».';
end $$;

create or replace function app.espace() returns text
  language sql stable parallel safe
  as $$ select coalesce(nullif(current_setting('app.espace', true), ''), app.espace_absent()) $$;

grant execute on function app.espace_absent() to role_app, role_collecte, role_envoi, role_suivi;

create or replace function app.purger_empreintes_evenements() returns integer
  language sql security definer set search_path = app, public
  as $$
  with x as (
    delete from app.empreintes m
    where m.genre = 'evenement'
      and case when app.espace() = 'chercheurs'
               then not exists (select 1 from app.espaces s where s.espace <> 'chercheurs' and m.cle like s.espace || '-%')
               else m.cle like app.espace() || '-%' end
      and not exists (select 1 from app.evenements e where e.id = m.cle
                      and coalesce(e.date_fin, e.date_debut, e.date_limite) >= current_date - 30)
      and not exists (select 1 from app.evenements e where e.id = m.cle and e.espace <> app.espace())
    returning 1)
  select count(*)::int from x $$;

revoke all on function app.purger_empreintes_evenements() from public;
grant execute on function app.purger_empreintes_evenements() to role_collecte;
