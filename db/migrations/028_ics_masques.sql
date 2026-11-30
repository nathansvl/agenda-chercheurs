-- 028 (30/11/2026) : abonnement iCal.
-- R27 : un événement masqué après coup (doublon, plateforme prédatrice, signalement) ne sort plus dans l'agenda de ceux
-- qui l'avaient enregistré ; la fiche et le .ics d'un seul événement le filtraient déjà.
-- R04 : la fonction rend aussi le pays, les coordonnées et le mode en ligne, pour donner à chaque heure le fuseau du lieu.
-- Le type de retour change : la fonction est recréée (aucune donnée touchée), puis ses droits sont reposés. Rejouable.
drop function if exists app.agenda_par_jeton(text);
create function app.agenda_par_jeton(h text)
  returns table (id text, titre text, date_debut text, date_fin text, heure_debut text, heure_fin text, lieu text, ville text, intervenants text,
                 resume text, lien text, valeur text, type text, date_limite text, pays text, lat double precision, lon double precision, en_ligne boolean)
  language sql stable security definer set search_path = app, public
  as $$
    select e.id, e.titre, to_char(e.date_debut,'YYYY-MM-DD'), to_char(e.date_fin,'YYYY-MM-DD'), e.heure_debut, e.heure_fin, e.lieu, e.ville, e.intervenants,
      case when e.source = 'ancien-agenda' then '' else e.resume end, e.lien, a.valeur, e.type, to_char(e.date_limite,'YYYY-MM-DD'),
      e.pays, e.lat, e.lon, e.en_ligne
    from app.jetons_agenda j
    join app.avis a on a.user_id = j.user_id and a.valeur in ('interesse','jyvais')
    join app.evenements e on e.id = a.evenement_id
    where j.jeton_hash = h and not e.masque and coalesce(e.date_limite, e.date_fin, e.date_debut) >= current_date - 30
    order by e.date_debut
  $$;
revoke all on function app.agenda_par_jeton(text) from public;
grant execute on function app.agenda_par_jeton(text) to role_app;
