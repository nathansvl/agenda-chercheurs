-- 004 : à la suppression d'un compte, les retours et signalements restent (ils servent à améliorer l'outil)
-- mais perdent tout lien avec la personne.
create or replace function app.oublier_moi() returns void
  language plpgsql volatile security definer set search_path = app, public
  as $$
  declare moi text := app.moi();
  begin
    if moi is null then return; end if;
    update app.retours set user_id = null where user_id = moi;
    update app.signalements set user_id = null, contact = '' where user_id = moi;
  end $$;
revoke all on function app.oublier_moi() from public;
grant execute on function app.oublier_moi() to role_app;
