-- 07/12/2026 : décision de Nathan (QCM) : plafond IA commun porté de 60 à 100 $ par mois (thèmes toujours 30 $, classement
-- toujours 10 $), après le constat de 57 $ dépensés le 07/12 et l'arrivée d'Agathe et de ses collègues. Crédit Anthropic de
-- 200 $ par mois constaté sur la console. Les deux fonctions de la base qui portaient le plafond en dur sont réécrites à
-- partir de leur définition actuelle, seul le seuil change.
do $$
declare def text;
begin
  select pg_get_functiondef('app.budget_site_ok()'::regprocedure) into def;
  if position('< 60' in def) = 0 then raise exception 'budget_site_ok : seuil 60 introuvable'; end if;
  execute replace(def, '< 60', '< 100');
  select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and p.prosrc like '%total >= 59.7%';
  if def is null then raise exception 'fonction du classement direct : seuil 59.7 introuvable'; end if;
  execute replace(def, 'total >= 59.7', 'total >= 99.7');
end $$;
