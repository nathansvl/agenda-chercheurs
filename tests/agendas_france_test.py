"""Tests sans réseau du robot des agendas (collecte/agendas_france.py), 22/12/2026.

D11 : une parution de livre annoncée dans l'agenda de l'Institut des Amériques (frag-90a11ff5fa296f, « Citoyens
atlantiques… de Marieke Polfliet ») était entrée comme conférence. La page se déclare « Publication » dans le champ de
type des agendas Drupal : la fiche n'est plus lue comme un événement.

Lancer : python tests/agendas_france_test.py   (code de sortie 1 au premier échec)
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'collecte'))
import agendas_france as af  # noqa: E402

# Extraits réels des pages de l'Institut des Amériques (22/12/2026).
CHAMP = ('<div  class="group-floating"><div class="field field--name-field-type-evenement field--type-entity-reference '
         'field--label-hidden field__item">{}</div><div class="field field--name-field-dates-en-clair field--type-string '
         'field--label-hidden field__item">{}</div>')
PARUTION = CHAMP.format('Publication', 'Parution le 26 novembre 2026')


class ParutionDeLivre(unittest.TestCase):
    def test_publication_ecartee(self):
        self.assertTrue(af.page_pas_un_evenement(PARUTION))

    def test_parution_ecartee(self):
        self.assertTrue(af.page_pas_un_evenement(CHAMP.format(' Parution ', '')))

    def test_vrais_evenements_gardes(self):
        for t in ('Colloque', 'Séminaire', 'Webinaire', 'Journée d\'étude', 'Table ronde', 'Présentation d\'ouvrage'):
            self.assertFalse(af.page_pas_un_evenement(CHAMP.format(t, 'Le 5 janvier 2027')), t)

    def test_mot_publication_ailleurs_sans_effet(self):
        # Le mot dans le texte, un menu « Publications » ou une liste de parutions en marge ne suffit pas.
        h = ('<a href="/publications-0">Publications</a><p>Parution le 12 novembre 2026</p>'
             + CHAMP.format('Colloque', 'Le 14 janvier 2027'))
        self.assertFalse(af.page_pas_un_evenement(h))
        self.assertFalse(af.page_pas_un_evenement(''))
        self.assertFalse(af.page_pas_un_evenement(None))

    def test_fiche_pas_ouverte_comme_evenement(self):
        # Parcours complet de evenements_fiches, sans réseau : la parution ne sort pas, le colloque oui.
        COLLOQUE = ('<html><head><title>Populism Across Borders</title><script type="application/ld+json">'
                    '{"@context":"https://schema.org","@type":"Event","name":"Populism Across Borders: Challenges to '
                    'Democracy in the Americas","startDate":"2099-01-14T09:00:00+0100","location":{"@type":"Place",'
                    '"name":"Campus Condorcet","address":"Aubervilliers"}}</script></head><body>'
                    + CHAMP.format('Colloque', 'Le 14 janvier 2099') + '</body></html>')
        LIVRE = ('<html><head><title>Citoyens atlantiques</title><script type="application/ld+json">'
                 '{"@context":"https://schema.org","@type":"Event","name":"Citoyens atlantiques Migrants français à New '
                 'York et La Nouvelle-Orléans 1790-1860 de Marieke Polfliet","startDate":"2099-01-10T00:00:00+0100",'
                 '"endDate":"2099-02-10T00:00:00+0100","location":{"@type":"Place","name":""}}</script></head><body>'
                 + PARUTION + '</body></html>')
        base = 'https://www.institutdesameriques.fr/agenda'
        pages = {base: '<a href="/agenda/populism-across-borders">a</a><a href="/agenda/citoyens-atlantiques">b</a>',
                 base + '/populism-across-borders': COLLOQUE, base + '/citoyens-atlantiques': LIVRE}

        class Poli:
            def lire(self, u, conditionnel=False):
                return pages.get(u, ''), None

        import zoneinfo
        f = {'url': base, 'motif': r'www\.institutdesameriques\.fr/agenda/[a-z0-9-]+$'}
        cache = {}
        out = af.evenements_fiches(Poli(), f, zoneinfo.ZoneInfo('Europe/Paris'), set(), cache)
        titres = [e['titre'] for e in out]
        self.assertTrue(any(t.startswith('Populism') for t in titres), titres)
        self.assertFalse(any('Citoyens atlantiques' in t for t in titres), titres)
        self.assertEqual(cache[base + '/citoyens-atlantiques'], '0000-00-00')   # plus jamais rouverte


if __name__ == '__main__':
    r = unittest.main(exit=False, verbosity=1).result
    sys.exit(1 if (r.failures or r.errors) else 0)
