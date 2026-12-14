"""Tests unitaires des sources mer et sport du Var (collecte/var_mer_sport), sans réseau.

Lancer : python -X utf8 tests/var_mer_sport_test.py   (code de sortie 1 au premier échec)
Les extraits témoins reprennent le format des vraies sources relevé le 14/12/2026, datés en 2030 pour rester « à venir ».
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'collecte'))
import var_collecte as vc  # noqa: E402
from var_mer_sport import bandol, bormes, commun, kikourou, pierrefeu, utrail  # noqa: E402

ICS_KIKOUROU = """BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
DTSTART:20300120T083000Z
SUMMARY:Trail du Fenouillet - 14 km (La Crau - Var)
DESCRIPTION:https://www.kikourou.net/calendrier/course-1-trail_du_fenouillet_-_14_km-2030.html
UID:1
LAST-MODIFIED:20301201T100000Z
END:VEVENT
BEGIN:VEVENT
DTSTART:20300120T090000Z
SUMMARY:Trail du Fenouillet - 8.5 km (La Crau - Var)
DESCRIPTION:https://www.kikourou.net/calendrier/course-2-trail_du_fenouillet_-_8.5_km-2030.html
UID:2
END:VEVENT
BEGIN:VEVENT
DTSTART:20300710T070000Z
SUMMARY:L'AyguadoÃ¯se - 10 km (Ayguade Ceinturon - Var)
DESCRIPTION:https://www.kikourou.net/calendrier/course-3-l_ayguadoise-2030.html
UID:3
END:VEVENT
BEGIN:VEVENT
DTSTART:19700101T000000Z
SUMMARY:Course sans date (Hyeres - Var)
DESCRIPTION:https://www.kikourou.net/calendrier/course-4.html
UID:4
END:VEVENT
BEGIN:VEVENT
DTSTART:20300301T080000Z
SUMMARY:Course de Marseille - 10 km (Marseille - Bouches-du-Rhône)
DESCRIPTION:https://www.kikourou.net/calendrier/course-5.html
UID:5
END:VEVENT
END:VCALENDAR
"""


class Commun(unittest.TestCase):
    def test_communes(self):
        self.assertEqual(commun.commune('Ste Maxime')['ville'], 'Sainte-Maxime')
        self.assertEqual(commun.commune('Ayguade Ceinturon')['ville'], 'Hyères')
        self.assertEqual(commun.commune('La Londe Les Maures')['ville'], 'La Londe-les-Maures')
        self.assertEqual(commun.commune('Puget Ville')['ville'], 'Puget-Ville')
        self.assertIsNone(commun.commune('Marseille'))

    def test_heure_de_paris(self):
        import datetime as dt
        self.assertEqual(commun.utc_vers_paris(dt.datetime(2030, 1, 20, 8, 30)).hour, 9)   # hiver : +1
        self.assertEqual(commun.utc_vers_paris(dt.datetime(2030, 7, 10, 7, 0)).hour, 9)    # été : +2

    def test_mojibake(self):
        self.assertEqual(commun.demojibake('HyÃ¨res'), 'Hyères')
        self.assertEqual(commun.demojibake('Hyères'), 'Hyères')


class Kikourou(unittest.TestCase):
    def setUp(self):
        self.s = kikourou.lire(ICS_KIKOUROU, vc)

    def test_une_sortie_par_epreuve(self):
        self.assertEqual(len(self.s), 2)  # Fenouillet (2 distances) et L'Ayguadoise ; ni 1970, ni Marseille
        f = self.s[0]
        self.assertEqual(f['titre'], 'Trail du Fenouillet')
        self.assertEqual((f['date'], f['heure'], f['ville']), ('2030-01-20', '09:30', 'La Crau'))
        self.assertEqual(f['resume'], 'Distances : 14 km, 8,5 km.')
        self.assertTrue(f['lien'].startswith('https://www.kikourou.net/calendrier/course-1-'))
        self.assertEqual(f['source_maj'], '2030-12-01')

    def test_classement_sport(self):
        for e in self.s:
            self.assertEqual(e['type'], 'sport')
            self.assertIn('sport', e['familles'])
            self.assertTrue(e['id'].startswith('var-kikourou-'))
        self.assertIn('Trail', self.s[0]['themes'])

    def test_lieu_dit_et_accents(self):
        a = self.s[1]
        self.assertEqual(a['titre'], "L'Ayguadoïse")
        self.assertEqual((a['ville'], a['heure']), ('Hyères', '09:00'))

    def test_aucun_texte_pour_un_modele(self):
        self.assertIn('kikourou', vc.SANS_IA)
        for e in self.s:
            vc.poser_phrase(e)
            self.assertEqual(e['phrase'], '')
            self.assertNotIn('texte_page', e)


PAGE_UTRAIL = """<article class="race-card no-photo "><div class="card-body"><div class="card-copy"><div class="card-meta"><p class="card-date"><svg></svg><span>10 janvier 2030</span></p></div><h3><a class="card-main-link" href="/agenda/courses/297-l-ayguadoise/">L&#39;Ayguadoise</a></h3><p class="card-location"><svg><path d="M20"/></svg>Hyères (83)</p><div class="card-distances"><a href="#" aria-label="L&#39;Ayguadoise : parcours et préparation 5 km">5 <small>km</small></a><a href="#" aria-label="L&#39;Ayguadoise : parcours et préparation 10 km">10</a></div><p class="card-excerpt">Texte rédigé par le site.</p></div></div></article>
<article class="race-card "><div class="card-body"><p class="card-date"><svg></svg><span>12 janvier 2030 (à confirmer)</span></p><h3><a class="card-main-link" href="/agenda/courses/1-x/">Course incertaine</a></h3><p class="card-location"><svg></svg>Toulon (83)</p></div></article>
<article class="race-card "><div class="card-body"><p class="card-date"><svg></svg><span>23 au 25 avril 2030</span></p><h3><a class="card-main-link" href="/agenda/courses/892-la-western-azureenne/">La Western Azuréenne</a></h3><p class="card-location"><svg></svg>Grimaud (83)</p></div></article>"""


class UTrail(unittest.TestCase):
    def test_dates(self):
        import datetime as dt
        self.assertEqual(utrail.dates_de('10 janvier 2030'), (dt.date(2030, 1, 10), dt.date(2030, 1, 10)))
        self.assertEqual(utrail.dates_de('3 et 4 avril 2030'), (dt.date(2030, 4, 3), dt.date(2030, 4, 4)))
        self.assertEqual(utrail.dates_de('28 avril au 2 mai 2030'), (dt.date(2030, 4, 28), dt.date(2030, 5, 2)))
        self.assertEqual(utrail.dates_de('13 Décembre 2030'), (dt.date(2030, 12, 13), dt.date(2030, 12, 13)))
        self.assertIsNone(utrail.dates_de('12 janvier 2030 (à confirmer)'))

    def test_cartes(self):
        s = utrail.lire([PAGE_UTRAIL], vc)
        self.assertEqual([e['titre'] for e in s], ["L'Ayguadoise", 'La Western Azuréenne'])
        a, w = s
        self.assertEqual((a['ville'], a['date'], a['resume']), ('Hyères', '2030-01-10', 'Distances : 10 km, 5 km.'))
        self.assertEqual(a['lien'], 'https://www2.u-trail.com/agenda/courses/297-l-ayguadoise/')
        self.assertNotIn('rédigé', a['resume'])
        self.assertEqual((w['date'], w['date_fin']), ('2030-04-23', '2030-04-25'))
        self.assertEqual(a['type'], 'sport')


FICHE_BORMES = """<main><script>console.log( {"type":"FETE_ET_MANIFESTATION","nom":{"libelleFr":"Bain du jour de L'An"},"identifier":"SITRA2_EVE_8049204","localisation":{"adresse":{"adresse1":"la Favi\\u00e8re","adresse2":"Plage de la Favi\\u00e8re","commune":{"nom":"Bormes-les-Mimosas","codePostal":"83230"}},"geolocalisation":[]},"ouverture":{"periodesOuvertures":[{"dateDebut":"2030-01-01","dateFin":"2030-01-01","horaireOuverture":"15:00:00","horaireFermeture":"18:00:00"}]},"descriptionTarif":{"indicationTarif":"GRATUIT","gratuit":true},"informationsFeteEtManifestation":{"typesManifestation":[{"libelleFr":"Traditions et folklore"}],"categories":[{"libelleFr":"F\\u00eate locale"}]}} );</script><h1>Bain</h1>"""
ITEM_BORMES = {'id': 21311, 'link': 'https://www.ville-bormes.fr/agenda/bain-du-jour-de-lan/', 'modified': '2030-12-12T06:10:10',
               'title': {'rendered': 'Bain du jour de L&rsquo;An'}, 'class_list': ['event', 'event_theme-fete-locale']}


class Bormes(unittest.TestCase):
    def test_fiche(self):
        o = bormes.apidae_de(FICHE_BORMES)
        e = bormes.sortie_de(ITEM_BORMES, o, vc)
        self.assertEqual((e['titre'], e['date'], e['heure'], e['ville']), ("Bain du jour de L\u2019An", '2030-01-01', '15:00', 'Bormes-les-Mimosas'))
        self.assertEqual((e['lieu'], e['gratuit'], e['cle_externe']), ('Plage de la Favi\u00e8re', True, 'apidae:8049204'))
        self.assertEqual(e['resume'], '')  # faits et lien seulement
        self.assertIn('sport', e['familles'])
        self.assertIn('Bain de mer', e['themes'])

    def test_ccas_ecarte(self):
        o = bormes.apidae_de(FICHE_BORMES)
        it = dict(ITEM_BORMES, title={'rendered': 'Programme séjours et sorties CCAS 2030'})
        self.assertIsNone(bormes.sortie_de(it, o, vc))

    def test_sans_objet(self):
        self.assertIsNone(bormes.apidae_de('<html>rien</html>'))


def _item_pf(n, titre, debut, fin):
    return (f'<item><title>{titre}</title><link>https://www.pierrefeu-du-var.fr/evenement/x-{n}/</link>'
            f'<guid isPermaLink="false">event-{n}-20300101</guid><description><![CDATA[<p>Texte de la mairie.</p>]]></description>'
            f'<ev:startdate>{debut}</ev:startdate><ev:enddate>{fin}</ev:enddate></item>')


RSS_PIERREFEU = '<rss><channel>' + ''.join([
    _item_pf(1, 'Rugby face au RC Le Rocher', 'Sun, 13 Jan 2030 15:00:00 +0100', 'Sun, 13 Jan 2030 17:00:00 +0100'),
    _item_pf(2, 'Loto du handball', 'Sun, 20 Jan 2030 13:00:00 +0100', 'Sun, 20 Jan 2030 19:00:00 +0100'),
    _item_pf(3, 'Cin\u00e9ma &#171; Demain &#187;', 'Fri, 18 Jan 2030 17:00:00 +0100', 'Fri, 18 Jan 2030 18:50:00 +0100'),
    _item_pf(4, 'Concours Jeu Proven\u00e7al National', 'Wed, 15 May 2030 09:00:00 +0200', 'Fri, 17 May 2030 20:00:00 +0200'),
]) + '</channel></rss>'


class Pierrefeu(unittest.TestCase):
    def test_sport_seulement(self):
        s = pierrefeu.lire(RSS_PIERREFEU, vc)
        self.assertEqual([e['titre'] for e in s], ['Rugby face au RC Le Rocher', 'Concours Jeu Proven\u00e7al National'])
        r, p = s
        self.assertEqual((r['date'], r['heure'], r['fin'], r['ville']), ('2030-01-13', '15:00', '17:00', 'Pierrefeu-du-Var'))
        self.assertEqual((p['date'], p['date_fin'], p['heure']), ('2030-05-15', '2030-05-17', '09:00'))
        self.assertEqual(r['resume'], '')
        self.assertIn('Rugby', r['themes'])
        self.assertNotIn('Course \u00e0 pied', r['themes'])
        self.assertIn('ville-pierrefeu', vc.SANS_IA)


FICHE_BANDOL = ('<div class="article-date"><span class="date date-from"><span class="date-day">7</span></span></div>'
                '<span class="tag tag-place tag-place-renecros">Plage de R\u00e8necros</span>'
                '<a href="http://www.google.com/calendar/event?action=TEMPLATE&#038;text=Nettoyage&#038;dates=20300407T093000Z%20UTC/20300408'
                '&#038;details=Texte%20de%20la%20mairie">Google</a>')


class Bandol(unittest.TestCase):
    def test_titres(self):
        self.assertTrue(bandol.retenu('Compétition de SURF « JONSEN ISLAND NENE MASTER »'))
        self.assertTrue(bandol.retenu('Opération de nettoyage de la Plage de rènecros'))
        self.assertFalse(bandol.retenu('ANNULE Promenade en mer'))
        self.assertFalse(bandol.retenu('Concert de Noël'))

    def test_fiche(self):
        it = {'id': 5, 'link': 'https://www.bandol.fr/evenement/nettoyage/', 'modified': '2030-01-01T00:00:00',
              'title': {'rendered': 'Op\u00e9ration de nettoyage de la Plage de r\u00e8necros'}}
        e = bandol.sortie_de(it, FICHE_BANDOL, vc)
        self.assertEqual((e['date'], e['date_fin'], e['heure'], e['lieu']), ('2030-04-07', None, '09:30', 'Plage de R\u00e8necros'))
        self.assertEqual(e['resume'], '')
        self.assertIn('Nettoyage de plage', e['themes'])


class ThemesSport(unittest.TestCase):
    """LOG20 (revue du 14/12/2026) : motifs cherchés mot à mot, plus de faux positifs dans le titre collé."""

    def test_faux_positifs(self):
        self.assertEqual(commun.themes_sport('Atelier développement durable', defaut=False), [])
        self.assertEqual(commun.themes_sport('Marchés de Noël', defaut=False), [])
        self.assertEqual(commun.themes_sport('Course aux œufs de Pâques', defaut=False), [])
        self.assertEqual(commun.themes_sport('Course de caisses à savon', defaut=False), [])
        self.assertEqual(commun.themes_sport('Course des garçons de café', defaut=False), [])
        self.assertNotIn('Course à pied', commun.themes_sport('Course aux œufs de Pâques'))

    def test_vraies_epreuves(self):
        self.assertEqual(commun.themes_sport('Trail du Fenouillet - 14 km'), ['Trail'])
        self.assertEqual(commun.themes_sport('Semi-marathon de Toulon', defaut=False), ['Course à pied'])
        self.assertEqual(commun.themes_sport('Marche nordique', defaut=False), ['Randonnée'])
        self.assertEqual(commun.themes_sport('Bike and Run de Hyères', defaut=False), ['Triathlon et multisports'])
        self.assertEqual(commun.themes_sport('Randonnée VTT', defaut=False), ['Vélo', 'Randonnée'])
        self.assertEqual(commun.themes_sport('Swimrun des îles', defaut=False), ['Swimrun', 'Nage en eau libre'])
        self.assertEqual(commun.themes_sport('Corrida de Noël', defaut=False), ['Course à pied'])
        self.assertEqual(commun.themes_sport('Les Foulées du Pradet'), ['Course à pied'])
        self.assertEqual(commun.themes_sport('Cyclotourisme : sortie du dimanche', defaut=False), ['Vélo'])


if __name__ == '__main__':
    r = unittest.main(exit=False, verbosity=1).result
    sys.exit(0 if r.wasSuccessful() else 1)
