"""Tests unitaires des sources pro du Var (collecte/var_pro), un par famille de format, sans réseau.

Lancer : python tests/var_pro_test.py   (code de sortie 1 au premier échec)
Les pages témoins sont des extraits réduits des vraies pages relevées le 09/12/2026 (même balisage), datés en 2030 pour
rester « à venir ».
"""
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'collecte'))
import var_collecte as vc  # noqa: E402
from var_pro import commun, html_simple, ical, jsonld, openagenda, rss, tpm  # noqa: E402


class GeoHorsLigne(commun.Geocodeur):
    """Géocodeur sans réseau : communes du Var, plus Marseille et Singapour (hors de France : rien)."""
    def __init__(self):
        self.cache, self.fichier, self.web = {}, None, None

    def ville(self, nom, cp=''):
        c = commun.commune_var(nom, cp)
        if c:
            return c['nom'], c['lat'], c['lon']
        return {'marseille': ('Marseille', 43.2965, 5.3698), 'montpellier': ('Montpellier', 43.611, 3.877)}.get(commun.normaliser(nom))


GEO = GeoHorsLigne()


class Commun(unittest.TestCase):
    def test_dates_texte(self):
        d = commun.dt.date
        ref = d(2030, 1, 1)
        cas = {
            'Mercredi 9 et jeudi 10 octobre 2030': [(d(2030, 10, 9), d(2030, 10, 9)), (d(2030, 10, 10), d(2030, 10, 10))],
            '3 au 10 décembre 2030': [(d(2030, 12, 3), d(2030, 12, 10))],
            '23-25 novembre 2030': [(d(2030, 11, 23), d(2030, 11, 25))],
            'Du 11 septembre 2030 au 3 janvier 2031': [(d(2030, 9, 11), d(2031, 1, 3))],
            'June 1 - June 4, 2030': [(d(2030, 6, 1), d(2030, 6, 4))],
            '24 novembre et 1er décembre 2030 - 18h': [(d(2030, 11, 24), d(2030, 11, 24)), (d(2030, 12, 1), d(2030, 12, 1))],
            'sans date': [],
        }
        for t, attendu in cas.items():
            self.assertEqual(commun.dates_texte(t, ref), attendu, t)
        self.assertEqual(commun.dates_texte('15 décembre', d(2030, 12, 1)), [(d(2030, 12, 15), d(2030, 12, 15))])

    def test_heures(self):
        self.assertEqual(commun.heures('6 février de 9h à 16h'), ('09:00', '16:00'))
        self.assertEqual(commun.heures('De 10h00 à 12h00'), ('10:00', '12:00'))
        self.assertEqual(commun.heures('09:00 - 17:00'), ('09:00', '17:00'))
        self.assertEqual(commun.heures('Jeudi 10 décembre - 18h30'), ('18:30', ''))

    def test_zone(self):
        self.assertTrue(commun.dans_zone(43.1242, 5.9280))       # Toulon
        self.assertTrue(commun.dans_zone(43.2965, 5.3698))       # Marseille, à moins d'une heure de Saint-Zacharie
        self.assertFalse(commun.dans_zone(43.611, 3.877))        # Montpellier
        self.assertEqual(commun.commune_dans_texte('Palais Neptune • Toulon')['nom'], 'Toulon')
        self.assertEqual(commun.commune_dans_texte('Porquerolles Island (French Riviera)')['nom'], 'Hyères')
        self.assertEqual(commun.commune_var('LA VALETTE DU VAR')['nom'], 'La Valette-du-Var')

    def test_themes(self):
        self.assertEqual(commun.themes_pro('Salon de l\'étudiant de Toulon'), ['pro.formation.orientation'])
        self.assertIn('pro.entrepreneuriat.creation', commun.themes_pro('2h chrono pour réussir votre création d\'entreprise'))
        self.assertIn('pro.emploi.reconversion', commun.themes_pro('Atelier VAE'))
        self.assertEqual(commun.themes_pro('Présentation générale', defaut='pro.emploi'), ['pro.emploi'])
        for code in commun.themes_pro('Matinale Europe : financements européens pour l\'ESS'):
            self.assertTrue(code.startswith('pro.') and code in commun.NOEUDS_PRO, code)


OA = {'events': [
    {'uid': 1, 'state': 2, 'status': 1, 'title': {'fr': 'Forum Diversification'}, 'slug': 'forum',
     'description': {'fr': 'Rendez-vous au Forum Diversification. ' + 'Texte long. ' * 40}, 'conditions': {'fr': 'Gratuit sur inscription'},
     'timings': [{'begin': '2030-02-05T13:00:00+01:00', 'end': '2030-02-05T17:00:00+01:00'}], 'attendanceMode': 1,
     'location': {'name': 'Communauté de communes Coeur du Var, Le Luc (83)', 'address': 'Quartier Précoumin', 'city': 'Le Luc',
                  'latitude': 43.3778, 'longitude': 6.2983, 'department': 'Var'},
     'canonicalUrl': 'https://openagenda.com/chambres-agriculture-paca/events/1_forum',
     'rights': {'licensor': {'name': "Chambres d'agriculture Provence-Alpes-Côte-d'Azur"}}, 'updatedAt': '2030-01-01T00:00:00Z'},
    {'uid': 2, 'state': 2, 'status': 1, 'title': {'fr': 'Salon à Lyon'}, 'timings': [{'begin': '2030-02-05T13:00:00+01:00', 'end': '2030-02-05T17:00:00+01:00'}],
     'attendanceMode': 1, 'location': {'city': 'Lyon', 'latitude': 45.76, 'longitude': 4.83, 'department': 'Rhône'}},
    {'uid': 3, 'state': 2, 'status': 6, 'title': {'fr': 'Annulé'}, 'timings': [{'begin': '2030-02-05T13:00:00+01:00', 'end': '2030-02-05T17:00:00+01:00'}],
     'location': {'city': 'Toulon', 'latitude': 43.12, 'longitude': 5.93}},
]}


class OpenAgenda(unittest.TestCase):
    def test_lire(self):
        x, _ = openagenda.lire('sp02', json.dumps(OA), journal=lambda *a: None)
        self.assertEqual(len(x), 1)
        e = x[0]
        self.assertEqual((e['id'], e['date'], e['heure'], e['fin'], e['ville']), ('var-pro-sp02-1', '2030-02-05', '13:00', '17:00', 'Le Luc'))
        self.assertTrue(e['gratuit'])
        self.assertLessEqual(len(e['resume']), 301)           # contenu complet, coupé vers 300 signes
        self.assertEqual(e['licence'], 'Licence Ouverte 2.0')
        self.assertIn('pro.agriculture', e['themes_codes'][0])  # thème par défaut du producteur, faute de mieux dans le texte
        self.assertEqual(e['lieu'], 'Communauté de communes Coeur du Var, Le Luc (83), Quartier Précoumin')

    def test_sp01_export_public_sans_cle(self):
        """Sans OPENAGENDA_KEY, SP01 lit l'export public de la page de l'agenda, sans en-tête de clé."""
        os.environ.pop('OPENAGENDA_KEY', None)
        ft = {'events': [{'uid': 9, 'state': 2, 'status': 1, 'title': {'fr': 'Atelier VAE'}, 'slug': 'atelier-vae',
                          'description': {'fr': 'Réunion d information sur la VAE.'}, 'attendanceMode': 1,
                          'timings': [{'begin': '2030-12-11T09:00:00+01:00', 'end': '2030-12-11T11:00:00+01:00'}],
                          'location': {'name': 'Agence DRAGUIGNAN', 'address': '83300 Draguignan', 'city': 'Draguignan',
                                       'latitude': 43.5366, 'longitude': 6.4646, 'department': 'Var'},
                          'rights': {'license': {'name': 'Licence Ouverte 2.0'}, 'licensor': {'name': 'Mes événements France Travail'}}},
                         {'uid': 10, 'state': 2, 'status': 1, 'title': {'fr': 'Sous droits réservés'}, 'attendanceMode': 1,
                          'timings': [{'begin': '2030-12-11T09:00:00+01:00', 'end': '2030-12-11T11:00:00+01:00'}],
                          'location': {'city': 'Toulon', 'latitude': 43.12, 'longitude': 5.93, 'department': 'Var'},
                          'rights': {'license': {'name': 'Tous droits réservés'}}}]}
        vus = []

        class Web:
            def get(self, url, entetes=None, garder=False):
                vus.append((url, entetes))
                return json.dumps(ft)
        x, n = openagenda.collecter(Web(), 'sp01', journal=lambda *a: None)
        self.assertEqual(n, {})
        self.assertEqual(len(vus), 1)
        self.assertIn('openagenda.com/agendas/38495884/events.v2.json', vus[0][0])
        self.assertNotIn('key', vus[0][1])
        self.assertEqual([(e['id'], e['heure'], e['ville'], e['licence']) for e in x],
                         [('var-pro-sp01-9', '09:00', 'Draguignan', 'Licence Ouverte 2.0')])  # droits réservés écartés

    def test_sp01_cle_en_option(self):
        """Avec OPENAGENDA_KEY, SP01 passe par l'API officielle, la clé dans l'en-tête et jamais dans l'adresse."""
        os.environ['OPENAGENDA_KEY'] = 'cle-de-test'
        vus = []

        class Web:
            def get(self, url, entetes=None, garder=False):
                vus.append((url, entetes))
                return json.dumps({'events': []})
        try:
            openagenda.collecter(Web(), 'sp01', journal=lambda *a: None)
        finally:
            os.environ.pop('OPENAGENDA_KEY', None)
        self.assertIn('api.openagenda.com/v2/agendas/38495884/events', vus[0][0])
        self.assertEqual(vus[0][1].get('key'), 'cle-de-test')
        self.assertNotIn('cle-de-test', vus[0][0])


CMA = '''<h1 class="offre-titre">2h chrono pour réussir votre création d&#039;entreprise</h1>
<h5>Thématique : Créer mon entreprise </h5>
<span style="x"><span style="padding:5px;">Tarif</span></span><br>
    65€ HT / 78€ TTC <i>(100% financé)</i>
</p>
<select><option value="" selected="selected"></option>
<option value="10702" data-typeoffre="prestation" data-debutsession="10/12/2030" data-finsession="" data-lieuexecution="107 AVENUE DES FRERES LUMIERES 83160 LA VALETTE DU VAR" data-heuredebut="14:00" data-heurefin="16:00" data-adresse="107 AVENUE DES FRERES LUMIERES 83160 LA VALETTE DU VAR">CMA PACA / Var (83) - 107 AVENUE DES FRERES LUMIERES 83160 LA VALETTE DU VAR - le 10/12/2030
<option value="7823" data-debutsession="11/12/2030" data-finsession="" data-lieuexecution="81 AVENUE LEON BERENGER 06700 ST LAURENT DU VAR" data-heuredebut="9:00" data-heurefin="12:00">CMA PACA / Alpes-Maritimes (06) - 81 AVENUE LEON BERENGER 06700 ST LAURENT DU VAR - le 11/12/2030
</select>'''

UTLN = '''<div data-elementor-type="loop-item" data-elementor-id="1" class="elementor e-loop-item post-1 category-agenda tag-formation">
<h2 class="elementor-heading-title elementor-size-default"><a href="https://www.univ-tln.fr/journee-portes-ouvertes/">Journée Portes Ouvertes de l&rsquo;Université de Toulon</a></h2>
<span class="acf-field">6 février 2030 de 9h à 16h</span><span class="acf-field">Campus La Garde, Toulon, Draguignan</span></div>
<div data-elementor-type="loop-item" data-elementor-id="2" class="elementor e-loop-item post-2 category-agenda tag-vie-de-campus">
<h2 class="elementor-heading-title elementor-size-default"><a href="https://www.univ-tln.fr/noel-solidaire/">Noël solidaire</a></h2>
<span class="acf-field">Vendredi 13 décembre 2030 à partir de 11h30</span><span class="acf-field">Campus de Toulon</span></div>
<div class="e-load-more-anchor"></div>'''

CAUE_LISTE = '''<a href="/agenda/formation-x"><h2 class="font-semibold">FORMATION - Réhabilitation énergétique d’habitats collectifs XXe</h2></a><span class="block">Jeudi 10 et vendredi 11 octobre 2030</span><p class="mt-2">Adapté <!-- -->aux publics<!-- --> <!-- -->: <!-- -->Collectivité, Professionnel</p>
<a href="/agenda/expo-y"><h2 class="font-semibold">EXPOSITION</h2></a><span class="block">Du 5 au 17 octobre 2030</span><p class="mt-2">Adapté aux publics : Particulier, Curieux</p>'''
CAUE_FICHE = '''<h3>Informations<br/><strong>pratiques</strong></h3><ul class="mt-0">
<li class="flex"><span class="w-1/3 text-sm font-semibold">Lieu</span><span class="w-2/3 text-sm">CAUE Var • Place Vincent Raspail (en face des halles), Toulon</span></li>
<li class="flex"><span class="w-1/3 text-sm font-semibold">Quand ?</span><span class="w-2/3 text-sm">Jeudi 10 octobre 2030 - 18h30</span></li></ul>'''

CRESS = '''<h1 class="e-title membogo-page-title">Matinale Europe : Quels financements européens pour l'ESS dans le Var ?</h1>
<div class="e-datetime"><p class="e-date"><span class="e-date">Le 10 octobre 2030</span><br /><span class="e-time">De 10h00 à 12h00</span></p></div>
<p><span class="e-place">TVT Innovation </span><br/><span class="e-street">Place des écoles Chalucet </span><br/><span class="e-city">Toulon </span></p>
<div class="e-prices"><span class="e-price-label"></span><span class="e-price-price">Gratuit !</span></div>'''

ORIENT = '''<p class="card-header_date">
09/01        </p>
        <p class="card-header_ville"><span>TOULON</span></p>
    </div><div class="card-body"><h5 class="card-title">Salon de l`&#233;tudiant de Toulon</h5>
<a class="stretched-link" href="/evenements/salon-de-letudiant-de-toulon">En savoir plus</a>'''
ORIENT_FICHE = '''<div>Retour 09/01 Salon de l'étudiant de Toulon Forums, salons <p>Vous êtes au lycée ?</p>
<p>Date : le samedi 9 février 2030</p><p>Horaires : De 9h à 17h</p><p>Lieu : Palais Neptune, Place Besagne, Toulon</p>
<p>Participez au salon en vous inscrivant gratuitement mais de manière obligatoire.</p> Retour Nous suivre</div>'''

POLEMER = '''<article class="event is-logo"><a href="https://polemermediterranee.com/evenements/club-europe/">
<div class="pastille"><div><span class="day">14</span><span class="month">Déc</span><span class="year">2030</span></div></div>
<div class="text-content"><span class="tag">Événements partenaires</span><span class="date">Marseille</span></div>
<h5>CLUB EUROPE &#8211; Innovation Fund &#038; CID</h5></a></article>
<article class="event"><a href="https://polemermediterranee.com/evenements/sea-asia/">
<div class="pastille"><div><span class="day">13</span><span class="month">Avr</span><span class="year">2030</span></div>
<div><span class="day">15</span><span class="month">Avr</span><span class="year">2030</span></div></div>
<div class="text-content"><span class="tag">Événements partenaires</span><span class="date">Singapour</span></div><h5>Sea Asia</h5></a></article>'''
POLEMER_FICHE = '<p>Rendez-vous le 14 décembre 2030 de 9h30 à 13h, Boulevard de Dunkerque à Marseille.</p>'


def _ev_semaine(uid, titre, desc='Découverte des métiers.'):
    return {'uid': uid, 'state': 2, 'status': 1, 'title': {'fr': titre}, 'slug': f's{uid}', 'attendanceMode': 1,
            'description': {'fr': desc}, 'timings': [{'begin': '2030-03-10T09:00:00+01:00', 'end': '2030-03-10T12:00:00+01:00'}],
            'location': {'name': 'Forum du Casino', 'city': 'Hyères', 'latitude': 43.12, 'longitude': 6.13, 'department': 'Var'},
            'rights': {'license': {'name': 'Licence Ouverte 2.0'}}}


class Semaines(unittest.TestCase):
    """SP12 Semaine de l'industrie et SP13 Semaine des métiers du tourisme (14/12/2026) : un agenda par édition."""

    def test_job_datings_et_scolaires_ecartes(self):
        corps = json.dumps({'events': [
            _ev_semaine(1, 'Forum des métiers du tourisme'),
            _ev_semaine(2, 'Job dating hôtellerie de plein air'),
            _ev_semaine(3, 'Zannier Île de Bendor recrute'),
            _ev_semaine(4, 'Forum emploi saisonniers et recrutement'),
            _ev_semaine(5, 'FORINDUSTRIE', 'Il est dédié **aux collégiens et aux lycéens** pour les accompagner.'),
            _ev_semaine(6, "VISITE D'ENTREPRISE – CNIM", "Visite des ateliers."),
            {**_ev_semaine(8, 'Visite centrale de Bois-Rouge'), 'location': {'city': 'Saint-André', 'postalCode': '97440',
                                                                            'latitude': 43.13, 'longitude': 5.90, 'department': 'Var'}},
        ]})
        x, _ = openagenda.lire('sp13', corps, journal=lambda *a: None, slug='semaine-des-metiers-du-tourisme-2030')
        self.assertEqual([e['id'] for e in x], ['var-pro-sp13-1', 'var-pro-sp13-4', 'var-pro-sp13-6'])
        self.assertIn('semaine-des-metiers-du-tourisme-2030', x[0]['source_url'])
        y, _ = openagenda.lire('sp12', corps, journal=lambda *a: None, slug='semaine-industrie-2030')
        self.assertEqual({e['id']: e['type'] for e in y}['var-pro-sp12-6'], 'visite')

    def test_uid_de_page(self):
        page = '{"agenda":{"uid":111,"slug":"autre"},"x":{"uid":6703377,"title":"SMT","slug":"semaine-des-metiers-du-tourisme-2027"}}'
        self.assertEqual(openagenda.uid_de_page(page, 'semaine-des-metiers-du-tourisme-2027'), 6703377)
        self.assertIsNone(openagenda.uid_de_page(page, 'semaine-des-metiers-du-tourisme-2028'))

    def test_collecter_annee_et_suivante(self):
        vus = []

        class Web:
            def get(self, url, entetes=None, garder=False):
                vus.append(url)
                if '/fr/' in url:  # page publique : seule l'édition 2030 existe
                    return '{"uid":42,"slug":"semaine-industrie-2030"}' if url.endswith('2030') else '<html></html>'
                return json.dumps({'events': [_ev_semaine(7, 'Visite usine')]})
        ancien = commun.AUJ
        commun.AUJ = commun.dt.date(2030, 1, 1)
        try:
            x, n = openagenda.collecter(Web(), 'sp12', journal=lambda *a: None)
        finally:
            commun.AUJ = ancien
        self.assertEqual(n, {})
        self.assertTrue(any('/agendas/42/events.v2.json' in u for u in vus))
        self.assertEqual(len(x), 1)


class HtmlSimple(unittest.TestCase):
    def test_cma(self):
        x = html_simple.cma_fiche('https://www.cmar-paca.fr/detail-offre/2h', CMA, GEO)
        self.assertEqual(len(x), 1)  # la session des Alpes-Maritimes est hors zone
        e = x[0]
        self.assertEqual((e['date'], e['heure'], e['fin'], e['ville']), ('2030-12-10', '14:00', '16:00', 'La Valette-du-Var'))
        self.assertEqual(e['prix'], '65€ HT / 78€ TTC (100% financé)')
        self.assertIsNone(e['gratuit'])     # financé n'est pas gratuit
        self.assertEqual(e['resume'], '')   # faits et lien seulement
        self.assertIn('pro.entrepreneuriat.creation', e['themes_codes'])

    def test_utln(self):
        x = [e for e in map(html_simple.utln_sortie, html_simple.utln_cartes(UTLN)) if e]
        self.assertEqual([e['titre'] for e in x], ['Journée Portes Ouvertes de l’Université de Toulon'])
        self.assertEqual((x[0]['date'], x[0]['heure'], x[0]['fin'], x[0]['ville']), ('2030-02-06', '09:00', '16:00', 'La Garde'))
        self.assertEqual(x[0]['themes_codes'], ['pro.formation.orientation'])

    def test_caue(self):
        cartes = html_simple.caue_cartes(CAUE_LISTE)
        self.assertEqual([c[0] for c in cartes], ['/agenda/formation-x'])
        e = html_simple.caue_fiche('/agenda/formation-x', cartes[0][1], cartes[0][2], CAUE_FICHE)
        self.assertEqual((e['date'], e['heure'], e['ville']), ('2030-10-10', '18:30', 'Toulon'))
        self.assertTrue(e['titre'].startswith('Formation : '))

    def test_cress(self):
        e = html_simple.cress_fiche('/evenement/matinale', CRESS, GEO)
        self.assertEqual((e['date'], e['heure'], e['fin'], e['ville'], e['prix'], e['gratuit']),
                         ('2030-10-10', '10:00', '12:00', 'Toulon', 'Gratuit', True))
        self.assertEqual(e['lieu'], 'TVT Innovation, Place des écoles Chalucet')

    def test_orientation(self):
        self.assertEqual(html_simple.orient_cartes(ORIENT)[0][3], 'TOULON')
        e = html_simple.orient_fiche('/evenements/salon-de-letudiant-de-toulon', "Salon de l'étudiant de Toulon", ORIENT_FICHE)
        self.assertEqual((e['date'], e['heure'], e['fin'], e['ville'], e['gratuit']), ('2030-02-09', '09:00', '17:00', 'Toulon', True))

    def test_polemer(self):
        cartes = html_simple.polemer_cartes(POLEMER)
        self.assertEqual(len(cartes), 2)
        e = html_simple.polemer_sortie(cartes[0], GEO, POLEMER_FICHE)
        self.assertEqual((e['date'], e['heure'], e['fin'], e['ville']), ('2030-12-14', '09:30', '13:00', 'Marseille'))
        self.assertIsNone(html_simple.polemer_sortie(cartes[1], GEO))  # Singapour : hors zone

    def test_jsonld(self):
        page = '''<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Event","name":"Colloque",
        "startDate":"2030-05-02T09:30:00+02:00","endDate":"2030-05-02T17:00:00+02:00","eventAttendanceMode":"https://schema.org/OfflineEventAttendanceMode",
        "location":{"@type":"Place","name":"Palais Neptune","address":{"postalCode":"83000","addressLocality":"Toulon"}},
        "offers":{"price":"0"}}]}</script>'''
        x = jsonld.evenements(page)
        self.assertEqual(len(x), 1)
        self.assertEqual((x[0]['debut'].isoformat(), x[0]['heure'], x[0]['heure_fin'], x[0]['ville'], x[0]['gratuit']),
                         ('2030-05-02', '09:30', '17:00', 'Toulon', True))


FLUX = '''<rss><channel><item><title>PROGRAMMATION 2030 journées portes ouvertes</title>
<link>https://www.cfadubatiment.fr/actualites-cfa/jpo-2030/</link><category><![CDATA[CFA de Toulon]]></category>
<content:encoded><![CDATA[<p>Dans nos six centres (Arles, Marseille, Toulon, Antibes).</p><p>DATES DES JOURNÉES PORTES OUVERTES 2030</p>
<p>Mercredi 17 février 2030 : 9h-16h</p><p>Samedi 3 avril 2030 : 9h-12h (uniquement le matin)</p>]]></content:encoded></item>
<item><title>Remises de diplômes 2030</title><link>https://www.cfadubatiment.fr/actualites-cfa/remises/</link>
<content:encoded><![CDATA[<p>Calendrier des cérémonies Marseille : 10 décembre 2030 Toulon : 15 décembre 2030 Arles : 16 décembre 2030</p>]]></content:encoded></item>
<item><title>Worldskills</title><link>https://x/</link><content:encoded><![CDATA[rien]]></content:encoded></item></channel></rss>'''
CFA_PAGE = '<p>+ d’infos : 04 CFA du Bâtiment Toulon 450 rue François Arago Campus La Grande Tourrache 83130 La Garde (Var) 04 94</p>'


class Rss(unittest.TestCase):
    def test_cfa(self):
        adr = rss.adresse_toulon(CFA_PAGE)
        self.assertEqual(adr[1]['nom'], 'La Garde')
        x = rss.sorties(FLUX, adr)
        self.assertEqual(len(x), 2)
        jpo, dipl = x
        self.assertEqual(jpo['seances'], ['2030-02-17', '2030-04-03'])
        self.assertEqual(dipl['date'], '2030-12-15')
        self.assertEqual(jpo['resume'], '')


ICS = '''BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART;TZID=Europe/Paris:20301202T183000
DTEND;TZID=Europe/Paris:20301202T203000
SUMMARY:Plan de mobilité : réunion publique
UID:10001-1-1@www.la-seyne.fr
LOCATION:Salle Bortolaso\\, 89 rue Jean-Philippe Rameau\\, Toulon
URL:https://www.la-seyne.fr/evenement/110703/
CATEGORIES:RÉUNION PUBLIQUE
END:VEVENT
BEGIN:VEVENT
DTSTART;TZID=Europe/Paris:20301203T200000
SUMMARY:Concert
UID:10002-1-1@www.la-seyne.fr
CATEGORIES:CONCERTS,SORTIES
END:VEVENT
END:VCALENDAR
'''


class Ical(unittest.TestCase):
    def test_seyne(self):
        x = ical.sorties(ICS, vc.ics_evenements, vc.ics_texte, vc.ics_date)
        self.assertEqual(len(x), 1)  # seulement la réunion publique (le concert reste à ical_seyne de var_collecte.py)
        e = x[0]
        self.assertEqual((e['date'], e['heure'], e['fin'], e['themes_codes'][0]), ('2030-12-02', '18:30', '20:30', 'pro.institutions'))


def _fiche_tpm(titre, quand, natures, commune, horaires, lieu):
    """Extrait réduit d'une fiche /agenda/<nom> de metropoletpm.fr relevée le 14/12/2026 (même balisage Drupal)."""
    tete = ''.join(f'<div class="x"> <p>{n}</p> </div>' for n in natures + [commune])
    bloc = lambda nom, txt: (f'<div class="flex"><div class="shrink-0"><svg class="svg" aria-hidden="true"><use '
                             f'xlink:href="/themes/images/spritemap.svg#{nom}"></use></svg></div><div class="t"><p>{txt}</p></div></div>')
    return (f'<html><body><main><h1 class="t"><span>{titre}</span> </h1> <div class="d">{quand}</div> {tete} </div></section>'
            + (bloc('time', horaires) if horaires else '') + bloc('marker', lieu)
            + '<div><p>Texte de présentation qui ne doit pas être repris : réunion publique à 18h à la mairie.</p></div></main></body></html>')


PLAN_TPM = '''<urlset><url><loc>https://metropoletpm.fr/agenda/reunion-publique-pdm</loc><lastmod>2030-01-02T10:00:00+01:00</lastmod></url>
<url><loc>https://metropoletpm.fr/actualites/x</loc></url><url><loc>javascript:alert(1)</loc></url>
<url><loc>https://metropoletpm.fr/agenda/conseil-metropolitain</loc></url></urlset>'''


class Tpm(unittest.TestCase):
    def test_plan(self):
        self.assertEqual(tpm.plan_agenda(PLAN_TPM), [('https://metropoletpm.fr/agenda/reunion-publique-pdm', '2030-01-02T10:00:00+01:00'),
                                                     ('https://metropoletpm.fr/agenda/conseil-metropolitain', '')])

    def test_reunion_publique_retenue(self):
        u = 'https://metropoletpm.fr/agenda/reunion-publique-pdm'
        f = tpm.lire_fiche(u, _fiche_tpm('Plan de mobilité : réunion d’information', 'Mardi 15 janvier 2030', ['Réunion publique'],
                                         'La Garde', 'Mardi 15 janvier<br>De 18h à 20h', 'Salle Gérard-Philipe – La Garde'))
        self.assertEqual(f['lieu'], 'Salle Gérard-Philipe – La Garde')
        e = tpm.sortie_de(u, f)
        self.assertEqual((e['id'], e['date'], e['heure'], e['fin'], e['ville'], e['lien'], e['resume'], e['themes_codes'][0]),
                         ('var-pro-sp14-reunion-publique-pdm', '2030-01-15', '18:00', '20:00', 'La Garde', u, '', 'pro.institutions'))

    def test_concertation_par_le_titre(self):
        f = tpm.lire_fiche('u', _fiche_tpm('Atelier de concertation sur le PLU', 'Jeudi 7 février 2030', ['Conférence / Débat / Rencontre'],
                                           'Toulon', '', 'Hôtel de la Métropole, Toulon'))
        self.assertTrue(tpm.retenue(f))
        self.assertEqual(tpm.sortie_de('https://metropoletpm.fr/agenda/plu', f)['heure'], '')  # pas d'heure inventée

    def test_hors_accord_ecarte(self):
        for natures, titre in [(['Congrès'], 'Conseil Métropolitain'), (['Théâtre'], 'L’Abolition des privilèges'),
                               (['Don du sang'], 'Don de sang')]:
            f = tpm.lire_fiche('u', _fiche_tpm(titre, 'Jeudi 17 janvier 2030', natures, 'Toulon', 'à 9h', 'Préfecture du Var Toulon'))
            self.assertFalse(tpm.retenue(f), titre)
            self.assertIsNone(tpm.sortie_de('https://metropoletpm.fr/agenda/x', f))

    def test_lien_http_seulement(self):
        f = tpm.lire_fiche('u', _fiche_tpm('Réunion publique', 'Jeudi 17 janvier 2030', ['Réunion publique'], 'Toulon', '', 'Toulon'))
        self.assertIsNone(tpm.sortie_de('javascript:alert(1)', f))


if __name__ == '__main__':
    r = unittest.main(exit=False, verbosity=1).result
    sys.exit(0 if r.wasSuccessful() else 1)
