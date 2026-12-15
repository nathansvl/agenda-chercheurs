"""Tests unitaires des sources grand public du repérage du 14/12/2026 (collecte/var_reperage), sans réseau.

Lancer : python tests/var_reperage_test.py   (code de sortie 1 au premier échec)
Les témoins reprennent le balisage des vraies pages relevées le 14/12/2026, datés en 2030 pour rester « à venir ».
"""
import datetime as dt
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'collecte'))
import var_collecte as vc  # noqa: E402
import var_reperage  # noqa: E402



def mod(nom):
    return sys.modules.get(f'var_reperage.{nom}')


def rando(uid, titre, ville='Cuers', insee='83049', lat=43.237, lon=6.071, licence='etalab-2.0'):
    return {'uid': uid, 'state': 2, 'status': 1, 'title': {'fr': titre},
            'longDescription': {'fr': 'Une randonnée en petit groupe entre célibataires. 🥾\n\n- **Parcours** : boucle, 8 km.\n\n'
                                      '**Inscription gratuite** sur RandoDate : https://www.randodate.fr/sortie/x'},
            'timings': [{'begin': '2030-03-10T09:30:00+01:00', 'end': '2030-03-10T13:30:00+01:00'}],
            'location': {'name': 'Départ du parcours « Boucle de Cuers »', 'city': ville, 'insee': insee,
                         'latitude': lat, 'longitude': lon, 'department': 'Var'},
            'links': [{'link': 'https://www.randodate.fr/sortie/boucle-2030-03-10'}, {'link': 'https://www.randodate.fr/randonnee-celibataire'}],
            'rights': {'license': {'id': licence}}, 'updatedAt': '2030-01-02T00:00:00Z'}


@unittest.skipUnless(mod('randodate'), 'RandoDate non branché')
class RandoDate(unittest.TestCase):
    def test_titre(self):
        t = mod('randodate').titre_affiche
        self.assertEqual(t('Rando pique-nique — Chapelle Sainte-Anne'), 'Randonnée pique-nique entre célibataires : Chapelle Sainte-Anne')
        self.assertEqual(t('Rando-resto — Toulon', 'Le tour de La Londe'), 'Randonnée et restaurant entre célibataires : Le tour de La Londe')
        self.assertIsNone(t('Apéro des randonneurs — Draguignan'))

    def test_lire(self):
        corps = json.dumps({'events': [
            rando(1, 'Rando célibataires — Boucle de Cuers'),
            rando(2, 'Apéro des randonneurs — Toulon'),
            rando(3, 'Rando de groupe — Loin', 'Digne', '04070', 44.09, 6.23),
            rando(4, 'Rando célibataires — Sans licence', licence=''),
            rando(5, 'Rando célibataires — Saint-Martin', 'Saint-Martin (Var)', '83114', 43.5889, 5.8844),
        ]})
        x, ec = mod('randodate').lire(corps, vc)
        self.assertEqual([e['id'] for e in x], ['var-randodate-1', 'var-randodate-5'])
        self.assertEqual(ec, {'pas_une_randonnee': 1, 'hors_zone': 1, 'sans_licence': 1})
        e = x[0]
        self.assertEqual((e['date'], e['heure'], e['fin'], e['ville'], e['type'], e['gratuit']),
                         ('2030-03-10', '09:30', '13:30', 'Cuers', 'nature', True))
        self.assertTrue(e['titre'].startswith('Randonnée entre célibataires'))
        self.assertEqual(e['lien'], 'https://www.randodate.fr/sortie/boucle-2030-03-10')
        self.assertIn('Randonnée pédestre', e['themes'])
        self.assertNotIn('http', e['resume'])
        self.assertEqual(x[1]['ville'], 'Saint-Martin-de-Pallières')  # nom tiré du code INSEE


WIX = '''<html><script type="application/json" id="wix-warmup-data">%s</script></html>''' % json.dumps({'appsWarmupData': {'x': {'events': {'events': [
    {'id': 'a', 'slug': 'conference-3003', 'title': 'Conférence 3003',
     'description': '“La comédienne Eve Lavallière ou l’étonnant destin d’une enfant de Toulon” , par Jean-Marc DELCOURTE, sociétaire.',
     'scheduling': {'config': {'endDateHidden': True}, 'startDateFormatted': '15 mars 2030', 'startTimeFormatted': '18:00',
                    'endDateFormatted': '', 'endTimeFormatted': ''},
     'location': {'name': 'Toulon', 'coordinates': {'lat': 43.121, 'lng': 5.934}, 'address': '10 Rue Saint-Andrieux, 83000 Toulon, France',
                  'fullAddress': {'city': 'Toulon', 'streetAddress': {'apt': 'Espace Saint Andrieux'}}},
     'registration': {'type': 1}, 'modified': '2030-01-05T00:00:00Z'},
    {'id': 'b', 'slug': 'visite-fontaines', 'title': 'Visite des fontaines de Toulon', 'description': 'Cette visite gratuite...',
     'scheduling': {'config': {}, 'startDateFormatted': '16 mars 2030', 'startTimeFormatted': '14:00',
                    'endDateFormatted': '16 mars 2030', 'endTimeFormatted': '17:00'},
     'location': {'name': 'Salle exposition', 'fullAddress': {'city': 'Toulon'}}, 'registration': {'type': 2, 'ticketing': {'lowestPrice': '€0'}}},
]}}}})


@unittest.skipUnless(mod('avt'), 'Amis du Vieux Toulon non branché')
class AmisVieuxToulon(unittest.TestCase):
    def test_wix(self):
        evs = mod('avt').evenements_wix(WIX)
        self.assertEqual(len(evs), 2)
        c = mod('avt').sortie_de(evs[0], 'conferences', vc)
        self.assertEqual(c['titre'], "Conférence : La comédienne Eve Lavallière ou l’étonnant destin d’une enfant de Toulon, par Jean-Marc Delcourte")
        self.assertEqual((c['date'], c['heure'], c['fin'], c['type'], c['lieu']),
                         ('2030-03-15', '18:00', '', 'conference', 'Espace Saint Andrieux, 10 Rue Saint-Andrieux'))
        self.assertEqual(c['lien'], 'https://www.amisduvieuxtoulon.fr/event-details/conference-3003')
        v = mod('avt').sortie_de(evs[1], 'visites', vc)
        self.assertEqual((v['type'], v['gratuit'], v['heure'], v['fin']), ('visite', True, '14:00', '17:00'))
        self.assertIn('Visite guidée', v['themes'])


CARTE = '''<a href="https://destinationsvinsdeprovence.com/sit/degustation-de-noel-8070628/" class="card card-agenda" data-lat="43.135"
   data-lng="6.151" data-id="8070628"><span class="tag surtitre tag-domain-name">Domaine des trois chênes</span>
   <time class="dt dtstart" datetime="2030-12-18"></time><span class="title-card">Dégustation de Noel au Domaine des Trois chênes</span>
   <span class="location">Hyères</span></a>
<a href="https://destinationsvinsdeprovence.com/sit/escape-1/" class="card card-agenda" data-lat="43.2" data-lng="6.1" data-id="1">
   <time class="dt dtstart" datetime="2030-01-01"></time><time class="dt dtend" datetime="2030-12-31"></time>
   <span class="title-card">Escape game</span><span class="location">Hyères</span></a>
<a href="https://destinationsvinsdeprovence.com/sit/noel-2/" class="card card-agenda" data-lat="43.61" data-lng="5.31" data-id="2">
   <time class="dt dtstart" datetime="2030-12-02"></time><span class="title-card">Noël à Beaupré</span><span class="location">Saint-Cannat</span></a>
<a href="https://destinationsvinsdeprovence.com/sit/visite-3/" class="card card-agenda" data-lat="43.12" data-lng="5.93" data-id="3">
   <time class="dt dtstart" datetime="2030-12-12"></time><span class="title-card">Visite guidée : Toulon au fil du temps</span>
   <span class="location">Toulon</span></a>
<a href="/agenda/page/8/">8</a>'''


@unittest.skipUnless(mod('vins'), 'Vins de Provence non branché')
class VinsProvence(unittest.TestCase):
    def test_cartes(self):
        v = mod('vins')
        cs = v.cartes(CARTE)
        self.assertEqual(len(cs), 4)
        self.assertEqual(v.derniere_page(CARTE), 8)
        r = [v.sortie_de(c, vc) for c in cs]
        self.assertEqual([x[1] for x in r], ['', 'permanent', 'hors_zone', ''])
        e = r[0][0]
        self.assertEqual((e['id'], e['cle_externe'], e['date'], e['ville']), ('var-vins-8070628', 'apidae:8070628', '2030-12-18', 'Hyères'))
        self.assertIn('Domaine viticole', e['themes'])
        self.assertIn('Dégustation', e['themes'])
        self.assertEqual(r[3][0]['themes'], [])  # visite d'office reprise par l'agenda : rien de viticole


FLUX = '''<rss><channel>
<item><title>Soirée astronomie samedi 21 septembre 2030</title><link>http://observatoireantares.fr/2030/09/soiree/</link>
<pubDate>Sat, 14 Sep 2030 09:56:44 +0000</pubDate></item>
<item><title>Soirée astronomie le samedi 14 mars</title><link>http://observatoireantares.fr/2030/03/mars/</link>
<pubDate>Tue, 10 Mar 2030 05:59:25 +0000</pubDate></item>
</channel></rss>'''
ARTICLE = '''<article><h1>Soirée</h1><p>Notre prochaine soirée publique aura lieu le samedi 21 septembre à 20h30.</p>
<p>Tarifs : 5 € adultes, 3 € enfants.</p><p>Réservations : https://www.helloasso.com/associations/antares/evenements/soiree</p>
<p>Cette entrée a été publiée dans Non classé</p></article>'''


@unittest.skipUnless(mod('antares'), 'Club Antarès non branché')
class Antares(unittest.TestCase):
    def test_flux_et_article(self):
        a = mod('antares')
        its = a.items(FLUX)
        self.assertEqual(a.date_du_titre(its[1]['titre'], its[1]['publie']), dt.date(2030, 3, 14))  # année de la publication
        e = a.sortie_de(its[0], ARTICLE, vc)
        self.assertEqual((e['date'], e['heure'], e['ville'], e['gratuit'], e['reservation']),
                         ('2030-09-21', '20:30', 'La Seyne-sur-Mer', False, 'reservation'))
        self.assertIn('5 €', e['prix'])
        self.assertIn('Astronomie', e['themes'])
        self.assertEqual(e['type'], 'conference')


@unittest.skipUnless(mod('tpm'), 'TPM non branché')
class Tpm(unittest.TestCase):
    def test_donnees(self):
        d = {'pdf': 'https://metropoletpm.fr/x.pdf', 'pdf_date': '2030-07-31', 'sorties': [
            {'id': 'loup', 'titre': 'Balade naturaliste « Sur les pas du loup »', 'date': '2030-11-21', 'heure': '10:00',
             'lieu': 'Châteauvallon', 'ville': 'Ollioules', 'reservation': True, 'type': 'nature', 'cats': ['Balade naturaliste']},
            {'id': 'crabe', 'titre': 'Suivi du crabe bleu', 'dates': ['2030-10-21', '2030-11-04'], 'heure': '10:00',
             'ville': 'Hyères', 'type': 'nature'},
            {'id': 'passe', 'titre': 'Passée', 'date': '2020-01-01', 'ville': 'Toulon'}]}
        x = mod('tpm').lire(d, vc)
        self.assertEqual([e['id'] for e in x], ['var-tpm-biodiv-loup', 'var-tpm-biodiv-crabe'])
        self.assertEqual((x[0]['source_maj'], x[0]['reservation'], x[0]['familles']), ('2030-07-31', 'reservation', ['nature']))
        self.assertEqual(x[1]['seances'], ['2030-10-21', '2030-11-04'])

    def test_fichier_reel(self):
        d = json.load(open(mod('tpm').DONNEES, encoding='utf-8'))
        self.assertTrue(d['pdf'].startswith('https://metropoletpm.fr/') and d['pdf_date'] and d['sorties'])


class ForumsMetiers(unittest.TestCase):
    """Choix de Nathan du 14/12/2026 : forums des métiers gardés (domaine Professionnel), job datings écartés."""

    def test_regle(self):
        for t in ["Forum de l'orientation, des métiers et de l'apprentissage", 'Trouve un job 2030', 'JOB IN HYERES',
                  "Salon de l'Étudiant de Toulon", 'Forum emploi saisonniers Belambra']:
            self.assertFalse(vc.a_exclure(t), t)
            self.assertTrue(vc.forum_metiers(t), t)
        for t in ['Job dating Naval Group', 'Recrutement agents de plage']:
            self.assertTrue(vc.a_exclure(t), t)
        self.assertFalse(vc.forum_metiers('Forum des associations'))
        e = vc.finir({'titre': "Forum de l'orientation et des métiers", 'date': '2030-02-04'}, 'dt')
        self.assertEqual((e['type'], e['themes_codes']), ('rencontre', ['pro.emploi.forums', 'pro.formation.orientation']))


class Ajouts15Decembre(unittest.TestCase):
    """S23, S29, S36 (ajoutés le 15/12/2026) : témoins repris des vraies pages, datés en 2030."""
    def test_natif(self):
        page = ('<script type="application/ld+json">{"@context":"https://schema.org","@type":"MusicEvent",'
                '"name":"Natif Festival 2030","startDate":"2030-08-20T15:00:00Z","endDate":"2030-08-22T23:00:00Z"}</script>')
        x = mod('natif').sorties_de(page, vc)
        self.assertEqual(len(x), 1)
        self.assertEqual((x[0]['date'], x[0]['date_fin'], x[0]['ville']), ('2030-08-20', '2030-08-22', 'Hyères'))
        self.assertNotIn('_texte_source', x[0])

    def test_oagc(self):
        t = ('CONF2030-11-17 Mardi 17 novembre 2030 à 18h30 " Des galaxies monstres cachées dans le bruit " Conférence '
             'prononcée par Prénom NOM, astrophysicien. Résumé de la conférence. Vendredi 09 octobre 2030 à 18h30 - '
             'Exceptionnellement à l\'Espace Brémond " SPHERE, Roman " Conférence prononcée par Autre NOM, astronome.')
        c = mod('oagc').conferences(t)
        self.assertEqual([(d.isoformat(), h, ti) for d, h, ti, _ in c],
                         [('2030-11-17', '18:30', 'Des galaxies monstres cachées dans le bruit'), ('2030-10-09', '18:30', 'SPHERE, Roman')])

    def test_roseline(self):
        page = ('<div class="agenda-item"> <a href="https://www.sainte-roseline.com/fr/atelier-floral-noel" title="x">'
                '<section><h3 class="agenda-item_title">Atelier floral de Noël</h3> <h4 class="agenda-item_subtitle">'
                'Dimanche 20 décembre</h4></section></a></div>')
        self.assertEqual(mod('roseline').blocs(page),
                         [('https://www.sainte-roseline.com/fr/atelier-floral-noel', 'Atelier floral de Noël', 'Dimanche 20 décembre')])

    def test_running(self):
        r = mod('running')
        self.assertEqual(r.categories('Semi Marathon de Hyères', 'parcours plats, trail en option'), ['Course sur route', 'Course à pied'])
        self.assertEqual(r.categories('La Thoronéenne', 'course nature de 12 km avec dénivelé'), ['Trail', 'Course à pied'])
        self.assertEqual(r.categories('Triathlon de Fréjus', ''), ['Triathlon', 'Multisport'])
        self.assertEqual(r.distances('14 km semi autonome et 8,5 km, puis 14 km'), ['14', '8,5'])
        page = ('<script type="application/ld+json">{"@type":"ItemList","itemListElement":[{"@type":"ListItem","item":'
                '{"@type":"SportsEvent","name":"Trail du Fenouillet","description":"14 km et 8,5 km","url":'
                '"https://running.life/fr/evenement/trail-du-fenouillet","startDate":"2030-12-20","endDate":"2030-12-20",'
                '"location":{"name":"La Crau","address":{"addressLocality":"La Crau"},"geo":{"latitude":43.1478,"longitude":6.0731}}}}]}</script>')
        e = r.sortie_de(r.evenements(page)[0], vc)
        self.assertEqual((e['date'], e['ville'], e['type'], e['resume']), ('2030-12-20', 'La Crau', 'sport', 'Distances : 14 km, 8,5 km.'))
        self.assertNotIn('_texte_source', e)


if __name__ == '__main__':
    r = unittest.main(exit=False, verbosity=1).result
    sys.exit(0 if r.wasSuccessful() else 1)
