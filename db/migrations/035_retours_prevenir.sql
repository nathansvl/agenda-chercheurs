-- 035 (01/12/2026, passe 3 des tests à l'aveugle, P3-21) : les neuf testeurs qui ont posé une question ont regretté que la
-- réponse ne soit pas envoyée par mail. Une case « Me prévenir par mail », cochée par défaut, est enregistrée avec la
-- question ; quand une réponse est publiée (colonne reponse remplie), envoi/reponses.ts envoie un mail court avec le lien de
-- « Mes questions et retours » (jamais le texte de la question ni de la réponse) et note prevenu_le. Rejouable.
alter table app.retours add column if not exists prevenir boolean not null default false;
alter table app.retours add column if not exists prevenu_le timestamptz;

-- role_envoi : lit seulement ce qu'il faut pour prévenir (qui, quelle question, si une réponse existe) et note l'envoi.
grant select (id, user_id, statut, reponse, prevenir, prevenu_le, cree_le) on app.retours to role_envoi;
grant update (prevenu_le) on app.retours to role_envoi;
drop policy if exists envoi_lire on app.retours;
create policy envoi_lire on app.retours for select to role_envoi using (prevenir and user_id is not null);
drop policy if exists envoi_maj on app.retours;
create policy envoi_maj on app.retours for update to role_envoi using (prevenir and user_id is not null) with check (true);

-- Les questions déjà posées : prévenir les comptes connectés, comme si la case avait été cochée (elle l'est par défaut).
-- Les réponses déjà publiées avant cette migration ne déclenchent aucun mail (elles ont déjà été lues sur la page).
update app.retours set prevenir = true where user_id is not null and reponse = '' and not prevenir;
update app.retours set prevenu_le = now() where reponse <> '' and prevenu_le is null;
