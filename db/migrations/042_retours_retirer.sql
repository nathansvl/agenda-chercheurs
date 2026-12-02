-- 042 (03/12/2026, passes 8 et 9 à l'aveugle, P8-15 et P9-15) : une question envoyée deux fois (l'envoi semblait ne pas
-- partir) restait en double dans « Mes questions et retours », sans moyen d'en retirer une. Chacun peut retirer sa propre
-- question tant qu'aucune réponse n'est publiée. Rejouable. Retour arrière :
-- `drop policy soi_retirer on app.retours; revoke delete on app.retours from role_app;`.
grant delete on app.retours to role_app;
drop policy if exists soi_retirer on app.retours;
create policy soi_retirer on app.retours for delete to role_app using (user_id = app.moi() and reponse = '');
