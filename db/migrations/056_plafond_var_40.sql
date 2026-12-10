-- 056 (10/12/2026) : plafond IA mensuel du Var relevé de 10 à 40 $, choix de Nathan : jugement quotidien des sorties nouvelles
-- par Sonnet 5.5 (environ 1 à 1,50 $ par jour, collecte/var-juger.ts), en plus des phrases. La première passe complète par
-- Opus 5.5 est notée hors plafond (poste tous-var-jugements-premiere-passe-hors-plafond, 055). Rejouable.
update app.espaces set plafond_ia_usd = 40 where espace = 'var';
