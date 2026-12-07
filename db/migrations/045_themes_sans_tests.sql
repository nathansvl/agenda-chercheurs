-- 07/12/2026 : décision de Nathan (QCM) : la recherche par thèmes ne sert que les vrais inscrits. Les 27 sujets en attente
-- venaient tous de comptes de test (@exemple.org, testeurs à l'aveugle, comptes supprimés) et auraient pris les 30 $ de janvier.
-- 1) statut « ecarte » (rien n'est effacé) ; 2) demander_themes ne met plus en file les termes d'un compte de test ;
-- 3) un terme écarté demandé plus tard par un vrai inscrit repasse en attente.
alter table app.themes_a_chercher drop constraint if exists themes_a_chercher_statut_check;
alter table app.themes_a_chercher add constraint themes_a_chercher_statut_check check (statut in ('attente', 'en_cours', 'fait', 'ecarte'));
-- Rejouable (07/12/2026, après coup : appliquée à la main, db/migrer.mjs butait sur 044) : si demander_themes écarte déjà
-- les comptes de test, tout le bloc est sauté, pour ne JAMAIS écarter les demandes de vrais inscrits arrivées depuis.
do $$
declare def text;
begin
  select pg_get_functiondef('app.demander_themes(text[], text[], text)'::regprocedure) into def;
  if position('@exemple.org' in def) > 0 then return; end if;
  update app.themes_a_chercher set statut = 'ecarte' where statut = 'attente';
  if position('r := left(coalesce(region' in def) = 0 then raise exception 'demander_themes : point d''insertion introuvable'; end if;
  def := replace(def, 'statut = case when x.statut = ''fait''', 'statut = case when x.statut = ''ecarte'' then ''attente'' when x.statut = ''fait''');
  def := replace(def, 'demande_le = case when x.statut = ''fait''', 'demande_le = case when x.statut = ''ecarte'' then now() when x.statut = ''fait''');
  execute replace(def, 'r := left(coalesce(region', 'if exists (select 1 from auth."user" u where u.id = app.moi() and u.email ilike ''%@exemple.org'') then return; end if;' || chr(10) || '  r := left(coalesce(region');
end $$;
