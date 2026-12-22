"""Tests sans réseau du collecteur researchseminars.org (collecte/researchseminars.py), 22/12/2026.

Lancer : python tests/researchseminars_test.py   (code de sortie 1 au premier échec)
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'collecte'))
import researchseminars as rs  # noqa: E402

JOUR = '2026-12-22'
INST = {'BU': {'city': 'Boston', 'name': 'Boston University'}, 'Bilkent': {'city': 'Ankara, Türkiye', 'name': 'Bilkent University'},
        'MIT': {'city': 'Cambridge, MA, USA', 'name': 'MIT'}}
THEMES = {'math': {'name': 'mathematics'}, 'math_NT': {'name': 'number theory'}, 'bio': {'name': 'Biology'}}


def serie(nom='S1', **k):
    s = {'shortname': nom, 'name': 'Number Theory Seminar', 'visibility': 2, 'deleted': False, 'is_conference': False,
         'institutions': ['BU'], 'timezone': 'US/Eastern', 'room': '', 'topics': ['math'], 'language': 'en', 'homepage': ''}
    s.update(k)
    return s


def expose(ctr=1, **k):
    x = {'seminar_id': 'S1', 'seminar_ctr': ctr, 'title': 'Counting number fields', 'speaker': 'Ada Lovelace',
         'speaker_affiliation': 'Oxford', 'start_time': '2027-01-12 15:00:00-05:00', 'end_time': '2027-01-12 16:00:00-05:00',
         'timezone': 'US/Eastern', 'online': False, 'room': 'CDS 365', 'hidden': False, 'deleted': False, 'display': True,
         'topics': ['math', 'math_NT'], 'language': 'en', 'abstract': 'A long abstract.',
         'live_link': 'https://zoom.us/j/123?pwd=secret', 'speaker_email': 'ada@example.org', 'token': 'abc'}
    x.update(k)
    return x


def conv(talks, series=None, deja=frozenset()):
    return rs.convertir(talks, series or [serie()], INST, THEMES, JOUR, deja)


class Conversion(unittest.TestCase):
    def test_faits_et_lien(self):
        (e,), _ = conv([expose()])
        self.assertEqual(e['id'], 'researchseminars-S1-1')
        self.assertEqual(e['lien'], 'https://researchseminars.org/talk/S1/1/')
        self.assertEqual((e['date'], e['heure'], e['fin']), ('2027-01-12', '15:00', '16:00'))
        self.assertEqual((e['ville'], e['pays'], e['en_ligne']), ('Boston', 'US', False))
        self.assertEqual(e['lieu'], 'CDS 365, Boston University')
        self.assertEqual(e['intervenants'], 'Ada Lovelace (Oxford)')
        self.assertEqual(e['type'], 'seminaire')
        self.assertEqual(e['disciplines'], ['Mathematics', 'number theory'])

    def test_rien_de_prive_ni_de_resume_affiche(self):
        (e,), _ = conv([expose()])
        self.assertEqual(e['resume'], '')
        brut = repr(e)
        for secret in ('zoom.us', 'ada@example.org', "'abc'"):
            self.assertNotIn(secret, brut)
        self.assertIn('A long abstract.', e['texte_source'])   # interne, pour le juge

    def test_en_ligne_heure_de_paris_et_pays_des_organisateurs(self):
        (e,), _ = conv([expose(online=True, room='')])
        self.assertTrue(e['en_ligne'])
        self.assertEqual((e['ville'], e['lieu'], e['pays']), ('', '', 'US'))
        self.assertEqual((e['date'], e['heure']), ('2027-01-12', '21:00'))   # 15 h à Boston = 21 h à Paris
        self.assertTrue(e['visio'])

    def test_en_ligne_pays_inconnu_reste_vide(self):
        (e,), _ = conv([expose(online=True, room='', timezone='Etc/UTC')], [serie(institutions=[], timezone='Etc/UTC')])
        self.assertEqual(e['pays'], '')

    def test_hybride(self):
        (e,), _ = conv([expose(online=True)])
        self.assertFalse(e['en_ligne'])
        self.assertTrue(e['visio'])

    def test_sans_titre_avec_intervenant(self):
        (e,), _ = conv([expose(title='')])
        self.assertEqual(e['titre'], 'Number Theory Seminar: Ada Lovelace')
        (e,), _ = conv([expose(title='TBA')])
        self.assertEqual(e['titre'], 'Number Theory Seminar: Ada Lovelace')

    def test_creneaux_vides_et_vacances_ecartes(self):
        r, ecarts = conv([expose(1, title='', speaker='TBD'), expose(2, title='', speaker='Holiday (No Seminar)'),
                          expose(3, title='pospond to 2027'), expose(4, title='Talk', hidden=True)])
        self.assertEqual(r, [])
        self.assertEqual(sum(ecarts.values()), 4)

    def test_serie_non_publique_et_deja_connu(self):
        r, _ = conv([expose()], [serie(visibility=1)])
        self.assertEqual(r, [])
        r, _ = conv([expose()], deja=frozenset({'researchseminars-S1-1'}))
        self.assertEqual(r, [])

    def test_hors_annee(self):
        r, _ = conv([expose(start_time='2026-12-01 15:00:00-05:00', end_time='')])
        self.assertEqual(r, [])

    def test_colloque_et_doublon_entre_series(self):
        s2 = serie('S2', is_conference=True)
        r, _ = conv([expose(), expose(seminar_id='S2')], [serie(), s2])
        self.assertEqual(len(r), 1)
        (e,), _ = conv([expose(seminar_id='S2')], [s2])
        self.assertEqual(e['type'], 'colloque')

    def test_ville_et_pays(self):
        self.assertEqual(rs.ville_pays(INST, ['Bilkent'], 'Europe/Istanbul'), ('Ankara', 'TR'))
        self.assertEqual(rs.ville_pays(INST, ['MIT'], ''), ('Cambridge', 'US'))
        self.assertEqual(rs.ville_pays(INST, [], 'Europe/Paris'), ('', 'FR'))
        self.assertEqual(rs.ville_pays({'X': {'city': 'Potsdam-Golm'}}, ['X'], 'Europe/Berlin'), ('Potsdam-Golm', 'DE'))

    def test_salle_qui_nomme_deja_l_institution(self):
        (e,), _ = conv([expose(room='SA 141, Bilkent university', timezone='Europe/Istanbul')],
                       [serie(institutions=['Bilkent'], timezone='Europe/Istanbul')])
        self.assertEqual(e['lieu'], 'SA 141, Bilkent university')

    def test_robot_annonce(self):
        self.assertEqual(rs.UA, 'AuxAguetsBot/1.0 (+https://auxaguets.org)')
        self.assertEqual(rs.Poli(ua=rs.UA).ua, rs.UA)


if __name__ == '__main__':
    r = unittest.main(exit=False, verbosity=1).result
    sys.exit(0 if r.wasSuccessful() else 1)
