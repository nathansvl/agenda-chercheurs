"""Tests sans réseau du lecteur de l'Académie nationale de médecine (collecte/academie_medecine.py), 22/12/2026.

Lancer : python tests/academie_medecine_test.py   (code de sortie 1 au premier échec)
"""
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'collecte'))
import academie_medecine as am  # noqa: E402


def page(*evenements):
    return '<html><body>' + ''.join(
        '<script type="application/ld+json">' + json.dumps(e) + '</script>' for e in evenements) + '</body></html>'


def ev(nom, debut, fin='', url='/?p=1000057952'):
    return {'@context': 'http://schema.org', '@type': 'Event', 'name': nom, 'startDate': debut, 'endDate': fin, 'url': url}


class Lecture(unittest.TestCase):
    def test_dates_sans_zero(self):
        d, h = am.instant('2027-1-12T14:00+1:00')
        self.assertTrue(h)
        self.assertEqual((d.date().isoformat(), d.strftime('%H:%M')), ('2027-01-12', '14:00'))
        d, h = am.instant('2026-12-8')
        self.assertFalse(h)
        self.assertEqual(d.date().isoformat(), '2026-12-08')
        self.assertEqual(am.instant('demain'), (None, False))

    def test_seance_dediee(self):
        (e,) = am.convertir(page(ev('Séance dédiée : « La mort subite »', '2027-2-9T14:00+1:00', '2027-2-9T17:00+1:00')), '2026-12-22')
        self.assertEqual(e['id'], 'academie-medecine-1000057952')
        self.assertEqual(e['lien'], 'https://www.academie-medecine.fr/?p=1000057952')
        self.assertEqual((e['date'], e['heure'], e['fin']), ('2027-02-09', '14:00', '17:00'))
        self.assertEqual((e['ville'], e['pays'], e['resume']), ('Paris', 'FR', ''))
        self.assertEqual(e['disciplines'], ['Médecine'])

    def test_seance_sans_theme_et_journee(self):
        r = am.convertir(page(ev('Séance', '2027-1-19T14:00+1:00', url='/?p=1'),
                              ev('Journée du Collège : innovations', '2027-3-4T08:45+1:00', url='/?p=2')), '2026-12-22')
        self.assertEqual(r[0]['titre'], "Séance de l'Académie nationale de médecine")
        self.assertEqual(r[1]['type'], 'colloque')

    def test_ecartes(self):
        r = am.convertir(page(ev('Sur invitation : remise des prix', '2027-1-5T14:00+1:00', url='/?p=3'),
                              ev('Séance passée', '2026-12-1T14:00+1:00', url='/?p=4')), '2026-12-22')
        self.assertEqual(r, [])

    def test_robot_annonce(self):
        self.assertEqual(am.UA, 'AuxAguetsBot/1.0 (+https://auxaguets.org)')


if __name__ == '__main__':
    r = unittest.main(exit=False, verbosity=1).result
    sys.exit(0 if r.wasSuccessful() else 1)
