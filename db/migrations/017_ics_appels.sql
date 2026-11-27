-- 017 : l'abonnement connaît le type et la date limite, pour présenter un appel comme une échéance avec rappel.
drop function if exists app.agenda_par_jeton(text);
create function app.agenda_par_jeton(h text)
  returns table (id text, titre text, date_debut text, date_fin text, heure_debut text, heure_fin text, lieu text, ville text, intervenants text, resume text, lien text, valeur text, type text, date_limite text)
  language sql stable security definer set search_path = app, public
  as $$
    select e.id, e.titre, to_char(e.date_debut,'YYYY-MM-DD'), to_char(e.date_fin,'YYYY-MM-DD'), e.heure_debut, e.heure_fin, e.lieu, e.ville, e.intervenants,
      case when e.source = 'ancien-agenda' then '' else e.resume end, e.lien, a.valeur, e.type, to_char(e.date_limite,'YYYY-MM-DD')
    from app.jetons_agenda j
    join app.avis a on a.user_id = j.user_id and a.valeur in ('interesse','jyvais')
    join app.evenements e on e.id = a.evenement_id
    where j.jeton_hash = h and coalesce(e.date_limite, e.date_fin, e.date_debut) >= current_date - 30
    order by e.date_debut
  $$;
revoke all on function app.agenda_par_jeton(text) from public;
grant execute on function app.agenda_par_jeton(text) to role_app;
