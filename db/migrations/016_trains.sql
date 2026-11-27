-- 016 : vrais temps de train (horaires ouverts SNCF, correspondances comprises), calculés par collecte/temps_train.py.
create table if not exists app.gares (id text primary key, nom text not null, lat double precision not null, lon double precision not null);
create table if not exists app.temps_train (de text not null, a text not null, minutes smallint not null, primary key (de, a));
create table if not exists app.temps_train_info (cle text primary key, valeur text not null);
grant select on app.gares, app.temps_train, app.temps_train_info to role_app, role_envoi;
grant select, insert, update, delete on app.gares, app.temps_train, app.temps_train_info to role_collecte;
