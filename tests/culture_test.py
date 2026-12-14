"""Tests sans réseau du socle culture (collecte/culture/commun.py et la conversion vers le Var), 15/12/2026.

Lancer : python tests/culture_test.py   (code de sortie 1 au premier échec)
"""
import datetime as dt
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'collecte'))
from culture import commun as c  # noqa: E402
import culture  # noqa: E402

J = c.AUJ + dt.timedelta(days=3)


class Fabricants(unittest.TestCase):
    def test_film_par_salle_avec_jours(self):
        e = c.film('C01', 'Le Film (VOST)', [J, J + dt.timedelta(days=2), c.AUJ - dt.timedelta(days=1)], 'https://x/f',
                   lieu='Salle', ville='Lyon', synopsis='Un résumé  long.')
        self.assertEqual(e['type'], 'projection')
        self.assertEqual(e['date'], J.isoformat())
        self.assertEqual(len(e['seances']), 2)
        self.assertEqual(e['oeuvre'], 'film:le-film')
        self.assertEqual(e['resume'], '')            # jamais de texte affiché
        self.assertEqual(e['texte_source'], 'Un résumé long.')
        self.assertTrue(e['id'].startswith('cult-c01-'))

    def test_meme_film_meme_oeuvre_entre_salles(self):
        a = c.film('C01', 'Le Film', [J], 'https://a', lieu='A', ville='X')
        b = c.film('C04', 'Le film (avant-première)', [J], 'https://b', lieu='B', ville='Y')
        self.assertEqual(a['oeuvre'], b['oeuvre'])

    def test_ia_interdite_pas_de_synopsis(self):
        e = c.film('C01', 'Titre', [J], 'https://a', lieu='A', ville='X', synopsis='texte', ia=False)
        self.assertNotIn('texte_source', e)

    def test_debat_a_part(self):
        d = c.debat('C01', 'Ciné-débat : Titre', J, 'https://a', lieu='A', ville='X', intervenants='Jeanne Martin')
        self.assertTrue(d['oeuvre'].startswith('debat:c01:'))
        self.assertEqual(d['date'], J.isoformat())
        self.assertIsNone(c.debat('C01', 'Passé', c.AUJ - dt.timedelta(days=1), 'https://a', lieu='A', ville='X'))

    def test_expo_debut_fin(self):
        e = c.expo('C12', 'Expo', None, J + dt.timedelta(days=60), 'https://a', lieu='Musée', ville='Marseille')
        self.assertEqual(e['type'], 'exposition')
        self.assertEqual(e['date'], c.AUJ.isoformat())
        self.assertEqual(e['date_fin'], (J + dt.timedelta(days=60)).isoformat())
        self.assertTrue(e['oeuvre'].endswith(':c12'))

    def test_rencontre_sans_oeuvre(self):
        e = c.rencontre('C12', 'Conférence', J, 'https://a', lieu='Musée', ville='Marseille')
        self.assertIsNone(e['oeuvre'])
        self.assertEqual(e['type'], 'conference')


class VersVar(unittest.TestCase):
    def test_conversion(self):
        import var_collecte as vc
        e = c.spectacle('C29', 'Pièce', [J, J + dt.timedelta(days=1)], 'https://a', lieu='Le Liberté', ville='Toulon',
                        synopsis='Présentation.')
        v = culture.vers_var(e, vc)
        self.assertTrue(v['id'].startswith('var-cult-'))
        self.assertEqual(v.get('oeuvre'), e['oeuvre'])
        self.assertEqual(v.get('synopsis'), 'Présentation.')
        self.assertFalse(v.get('description'))


if __name__ == '__main__':
    r = unittest.main(exit=False, verbosity=1).result
    sys.exit(1 if (r.failures or r.errors) else 0)
