"""S18 Meetup, calendriers iCal publics des groupes de rencontre du Var (apéros de langues, réseautage).

Relu le 15/12/2026 : robots.txt de meetup.com n'interdit pas /<groupe>/events/ical/ (seulement rss, atom, xml, /api/,
les recherches à paramètres) ; conditions (help.meetup.com, « Terms of Service », 5.4) : interdit d'extraire des données
« for a commercial purpose not permitted by these Terms » ; Aux aguets est gratuit et sans but commercial. On ne garde que
titre, date, heure, lieu et lien de l'événement ; aucun nom de membre, aucune description.
Groupes lus : ceux dont l'adresse est connue (GROUPES) ; un groupe muet rend 0 sans erreur.
"""
import re

SOURCE = 'meetup'
GROUPES = {'toulonhh': 'English Social Club - Toulon'}


def collecter(web, journal, vc):
    sortie, notes = [], {}
    for g, nom in GROUPES.items():
        corps = web.get(f'https://www.meetup.com/{g}/events/ical/', garder=True)
        if corps is None:
            notes[f'meetup-{g}'] = 'calendrier illisible ou refusé'
            continue
        n = 0
        for ev in vc.ics_evenements(corps):
            if 'DTSTART' not in ev:
                continue
            d1, h1 = vc.ics_date(ev['DTSTART'])
            if not d1 or d1 < vc.AUJ:
                continue
            titre = vc.ics_texte(ev.get('SUMMARY', ('', ''))[1])
            lieu = vc.ics_texte(ev.get('LOCATION', ('', ''))[1])
            lien = vc.ics_texte(ev.get('URL', ('', ''))[1]) or f'https://www.meetup.com/{g}/events/'
            dd = vc.periodes_vers_dates([(d1, None, h1, '')])
            if not dd or not titre:
                continue
            uid = re.sub(r'\W+', '', ev.get('UID', ('', titre))[1])[:40]
            ville = 'Six-Fours-les-Plages' if re.search(r'six[- ]fours', lieu, re.I) else 'Toulon'
            e = {'id': f'var-meetup-{uid}', 'titre': titre, **dd, 'lieu': lieu, 'ville': ville, 'lat': None, 'lon': None,
                 'resume': '', 'lien': lien, 'producteur': nom, 'source_url': f'https://www.meetup.com/{g}/', 'pays': 'FR'}
            vc.finir(e, SOURCE, ['Rencontre', 'Échange de langues', 'Afterwork'])
            e.pop('_texte_source', None)
            sortie.append(e)
            n += 1
        journal(f'  meetup {g} : {n} rendez-vous à venir')
    return sortie, notes
