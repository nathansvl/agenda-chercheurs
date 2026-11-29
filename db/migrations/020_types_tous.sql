-- 020 : tous les types d'événements cochés par défaut (test en personas du 29/11/2026). Les profils restés sur l'ancien
-- réglage par défaut, sans l'avoir jamais changé, passent à tous les types ; un réglage choisi n'est pas touché.
update app.profils set types = array['colloque','seminaire','appel','soutenance','conference','rencontre','exposition','projection',
  'festival','ecole','atelier','financement','audience','visite','spectacle']
where (select array_agg(x order by x) from unnest(types) x) =
      (select array_agg(x order by x) from unnest(array['colloque','seminaire','appel','soutenance','conference','rencontre','ecole','atelier','financement']) x);
