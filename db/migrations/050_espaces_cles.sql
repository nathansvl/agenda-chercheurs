-- 050 (08/12/2026) : suite de 049, à appliquer APRÈS le déploiement du code qui écrit « on conflict (user_id, espace) ».
-- Les clés d'une personne deviennent (personne, espace) : une même adresse peut avoir un profil chez les chercheurs et un
-- autre dans le Var. Les index uniques posés par 049 deviennent les clés ; les anciennes clés, plus étroites, partent.
-- Rejouable : chaque étape vérifie la définition actuelle.
do $$
declare
  r record;
begin
  for r in select * from (values
      ('profils',              'profils_pkey',                         'profils_user_espace',             'primary key'),
      ('jetons_agenda',        'jetons_agenda_pkey',                   'jetons_agenda_user_espace',       'primary key'),
      ('classements',          'classements_pkey',                     'classements_user_espace',         'primary key'),
      ('classements_demandes', 'classements_demandes_pkey',            'classements_demandes_user_espace','primary key'),
      ('ponts_gardes',         'ponts_gardes_pkey',                    'ponts_gardes_user_espace_pont',   'primary key'),
      ('envois',               'envois_user_id_semaine_key',           'envois_user_espace_semaine',      'unique'),
      ('mots_cles',            'mots_cles_user_id_mot_liste_key',      'mots_cles_user_espace_mot',       'unique'),
      ('personnes',            'personnes_user_id_nom_sens_key',       'personnes_user_espace_nom',       'unique')
    ) as v(tab, ancienne, indexe, genre)
  loop
    if exists (select 1 from pg_constraint where conname = r.ancienne and conrelid = ('app.' || r.tab)::regclass) then
      execute format('alter table app.%I drop constraint %I', r.tab, r.ancienne);
    end if;
    if not exists (select 1 from pg_constraint where conname = r.indexe and conrelid = ('app.' || r.tab)::regclass) then
      execute format('alter table app.%I add constraint %I %s using index %I', r.tab, r.indexe, r.genre, r.indexe);
    end if;
  end loop;
end $$;
