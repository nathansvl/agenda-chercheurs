-- 006 : rôle d'envoi du mail du lundi. Il lit les profils pour composer chaque mail, n'écrit que l'historique des envois.
-- Il n'est utilisé que par la tâche planifiée d'envoi, jamais par le site ni par la collecte.
grant usage on schema app to role_envoi;
grant select on app.evenements, app.ponts, app.profils, app.mots_cles, app.personnes, app.ponts_gardes, app.avis, app.envois to role_envoi;
grant insert, update on app.envois to role_envoi;
grant usage on all sequences in schema app to role_envoi;
grant execute on function public.unaccent_immutable(text), app.texte_recherche(text,text,text,text[]) to role_envoi;
grant usage on schema auth to role_envoi;
-- UA1 (30/11/2026) : sur une base neuve, auth."user" appartient à role_auth (migrer-auth.mjs) et ce grant échouait,
-- bloquant toutes les migrations suivantes. droits-auth.mjs le pose de toute façon ; ici il ne fait qu'essayer.
do $$ begin
  execute 'grant select ("id", "email") on auth."user" to role_envoi';
exception when others then raise notice 'grant sur auth.user laissé à droits-auth.mjs : %', sqlerrm;
end $$;
alter role role_envoi set search_path = app, public;
do $$
declare t text;
begin
  foreach t in array array['profils','mots_cles','personnes','ponts_gardes','avis','envois'] loop
    execute format('drop policy if exists envoi_lire on app.%I', t);
    execute format('create policy envoi_lire on app.%I for select to role_envoi using (true)', t);
  end loop;
  drop policy if exists envoi_ecrire on app.envois;
  create policy envoi_ecrire on app.envois for insert to role_envoi with check (true);
  drop policy if exists envoi_maj on app.envois;
  create policy envoi_maj on app.envois for update to role_envoi using (true);
end $$;
