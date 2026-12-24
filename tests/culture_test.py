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


class FauxWeb:
    """Pages données d'avance, aucune requête réseau."""
    def __init__(self, pages, jsons=None):
        self.pages, self.jsons = pages, jsons or {}

    def ia_permise(self, url):
        return True

    def epuise(self):
        return False

    def get(self, url, **k):
        return self.pages.get(url, '')

    def json(self, url, **k):
        return self.jsons.get(url)


AN = c.AUJ.year + 1


class SourcesAccord(unittest.TestCase):
    """Lecteurs branchés le 21/12/2026 après accord écrit : C03 Comoedia, C20 Gadagne, C23 MuAM."""

    def test_c03_types_gardes_et_ecartes(self):
        from culture import c03_comoedia as m
        liste = '<a href="/events/1-debat/">x</a><a href="/events/2-gouter/">y</a>'
        pd = 'https://www.cinema-comoedia.com/page-data/events/{}/page-data.json'
        ev = lambda t, typ: {'result': {'data': {'event': {'title': t, 'type': typ, 'startAt': f'{AN}-01-29T20:30:00',
                                                            'shortDescription': 'En présence du réalisateur.'}}}}
        w = FauxWeb({'https://www.cinema-comoedia.com/tous-les-evenements/': liste},
                    {pd.format('1-debat'): ev('Le film', 'Rencontre'), pd.format('2-gouter'): ev('Petit film', 'Ciné-Goûter')})
        out = m.collecter(w, lambda *a: None)
        self.assertEqual([e['titre'] for e in out], ['Le film'])
        self.assertEqual(out[0]['heure'], '20:30')
        self.assertEqual(out[0]['resume'], '')
        self.assertEqual(out[0]['lien'], 'https://www.cinema-comoedia.com/events/1-debat/')

    def test_c20_cartes_filtrees(self):
        from culture import c20_gadagne as m
        carte = ('<article about="{l}" class="node node--type-event clearfix card"><span class="name-musee">MHL</span>'
                 '<span class="encart">{c}</span><span class="field field--name-title">{t}</span>'
                 '<p class="date">Mercredi 10 février ' + str(AN) + ', 18h30</p><p>{s}</p></article>')
        h = (carte.format(l='/mhl/conf', c='Conférence', t='Louise Labé', s='Par une historienne')
             + carte.format(l='/mhl/atelier', c='Atelier', t='Atelier soie', s='Enfants 7-12 ans')
             + carte.format(l='/mhl/visite', c='Visite guidée', t='Lyonnaises', s='Parents-enfants 3-6 ans'))
        w = FauxWeb({'https://www.gadagne-lyon.fr/agenda': h})
        out = m.collecter(w, lambda *a: None)
        self.assertEqual([e['titre'] for e in out], ['Louise Labé'])
        self.assertEqual((out[0]['type'], out[0]['heure']), ('conference', '18:30'))
        self.assertTrue(out[0]['lieu'].startswith("Musée d'histoire de Lyon"))

    def test_c23_expos_et_conferences_sans_animations(self):
        from culture import c23_arts_et_metiers as m
        el = ('<div class="views-row"><a href="https://www.arts-et-metiers.net/musee/{l}"><div class="views-field views-field-title"><h2 class="field-content">{t}</h2></div>'
              '<div class="views-field views-field-field-manifestation"><span class="field-content">{c}</span></div>'
              '<div class="views-field views-field-field-affichage-dates"><span class="field-content">{d}</span></div>'
              '<div class="views-field views-field-field-resume"><span class="field-content">Résumé.</span></div></a></div>')
        h = '<div class="view-content">' + ''.join([
            el.format(l='expo', t='Lady Liberté', c='Exposition temporaire',
                      d=f'<p>Du <strong>22 septembre {AN - 1}</strong> au <strong>1<sup>er</sup> août {AN}</strong></p>'),
            el.format(l='conf', t='Photographier', c='Les jeudis du Cnam', d=f'Jeudi 28 janvier {AN} 18h30 (1h30)'),
            el.format(l='atelier', t='Ça roule', c='Animations - Atelier', d=f'Samedi 19 décembre {AN}')])
        w = FauxWeb({'https://www.arts-et-metiers.net/agenda/recherche': h})
        out = {e['titre']: e for e in m.collecter(w, lambda *a: None)}
        self.assertEqual(sorted(out), ['Lady Liberté', 'Photographier'])
        self.assertEqual(out['Lady Liberté']['date_fin'], f'{AN}-08-01')
        self.assertEqual((out['Photographier']['type'], out['Photographier']['heure']), ('conference', '18:30'))

    def test_branchees(self):
        codes = {code for code, _, _ in culture.SOURCES}
        self.assertTrue({'C03', 'C20', 'C23'} <= codes)


class LeRoyal(unittest.TestCase):
    """C38 Cinéma Le Royal (Toulon), branché le 24/12/2026 après l'accord du 15/12/2026 (DA31) : événements seulement,
    faits et lien, la fiche ne sert qu'au tri (texte_source)."""

    def test_c38_evenements(self):
        from culture import c38_royal as m
        base = 'https://www.cineroyaltoulon.com'
        plan = (f'<urlset><url><loc>{base}/evenements/91232-vesna/</loc></url><url><loc>{base}/films/1-x/</loc></url>'
                f'<url><loc>{base}/evenements/9-passe/</loc></url></urlset>')
        liste = '<a href="/evenements/91232-vesna/">En savoir plus</a><a href="/evenements/7-annule/">x</a>'
        ld = ('<script type="application/ld+json">{{"@context":"https://schema.org","@type":"Event","name":"{n}",'
              '"description":"En présence du réalisateur","startDate":"{d}","eventStatus":"https://schema.org/{s}",'
              '"keywords":"Avant-première","url":"{u}"}}</script><main><h1>{n}</h1><p>Un prêtre résiste.</p></main>')
        w = FauxWeb({base + '/sitemap-0.xml': plan, base + '/evenements/': liste,
                     base + '/evenements/91232-vesna/': ld.format(n='Vesna', d=f'{AN}-01-13T19:00:00+01:00', s='EventScheduled', u='v'),
                     base + '/evenements/9-passe/': ld.format(n='Vieux', d='2020-01-13T19:00:00+01:00', s='EventScheduled', u='p'),
                     base + '/evenements/7-annule/': ld.format(n='Annulé', d=f'{AN}-02-13T19:00:00+01:00', s='EventCancelled', u='a')})
        out = m.collecter(w, lambda *a: None)
        self.assertEqual([e['titre'] for e in out], ['Avant-première : Vesna'])
        e = out[0]
        self.assertEqual((e['date'], e['heure'], e['ville'], e['type']), (f'{AN}-01-13', '19:00', 'Toulon', 'projection'))
        self.assertEqual(e['lien'], base + '/evenements/91232-vesna/')
        self.assertEqual(e['resume'], '')                      # rien d'affiché
        self.assertIn('Un prêtre résiste', e['texte_source'])  # pour le tri seulement
        import var_collecte as vc
        v = culture.vers_var(e, vc)
        self.assertEqual((v['resume'], v.get('phrase', '')), ('', ''))
        self.assertEqual(v['producteur'], 'Cinéma Le Royal')
        self.assertIn('C38', {code for code, _, _ in culture.SOURCES})


class LieuJsonLd(unittest.TestCase):
    def test_nom_en_liste(self):
        import agendas_france as af
        self.assertEqual(af._lieu_ld({'name': ['Salle A', 'Salle B']})[0], 'Salle A, Salle B')


if __name__ == '__main__':
    r = unittest.main(exit=False, verbosity=1).result
    sys.exit(1 if (r.failures or r.errors) else 0)
