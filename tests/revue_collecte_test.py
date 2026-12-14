# Revue du 14/12/2026 : contrôles de la collecte (LOG10, LOG12, LOG13), sans réseau ni base.
#   python tests/revue_collecte_test.py
import datetime as dt, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'collecte'))
sys.stdout.reconfigure(encoding='utf-8')
import ical_europe as m, sciencesconf

echecs = 0
def ok(c, nom, detail=''):
    global echecs
    print(('OK  ' if c else 'ÉCHEC ') + nom + ('' if c else f' : {detail}'))
    if not c: echecs += 1

# LOG10 : l'orateur est coupé au premier tiret suivi d'un nom.
t, o = m.couper_orateur('Higher Universal Algebra in Dependent Type Theory - Eric Finster, Inria - Nantes')
ok(t == 'Higher Universal Algebra in Dependent Type Theory' and o.startswith('Eric Finster'), 'LOG10 : affiliation avec un tiret', (t, o))
t, o = m.couper_orateur('Model checking - Part 2 - Jean Dupont, LSV - ENS Cachan')
ok(t == 'Model checking - Part 2' and o.startswith('Jean Dupont'), 'LOG10 : tiret dans le titre', (t, o))

# LOG13 : DokuWiki nettoyé, visio relevée, complément d'adresse seulement pour une salle.
f = {'url': 'https://www.irif.fr/seminaires/x.ics', 'titre_orateur': 'tiret', 'lieu_complement': 'IRIF, bâtiment Sophie-Germain, 8 place Aurélie-Nemours, 75013 Paris',
     'nature': 'recherche', 'pays': 'FR', 'ville': 'Paris', 'nom': 'Séminaire'}
debut = dt.datetime.now() + dt.timedelta(days=10)
def evt(**k):
    return dict({'titre': '**IRIF Distinguished Talks Series**: Proofs ({{seminaires:irif:x.pdf |click here for the slides}}) - Ada Lovelace, ENS Lyon',
                 'debut': debut, 'fin': debut + dt.timedelta(hours=1), 'journee': False, 'uid': 'u1', 'lieu': 'Salle 3052'}, **k)
aujourdhui = dt.date.today().isoformat()
r = m.convertir(f, evt(), aujourdhui)
ok(r and '**' not in r['titre'] and '{{' not in r['titre'] and r['titre'].startswith('IRIF Distinguished Talks Series: Proofs'), 'LOG13 : titre sans DokuWiki', r and r['titre'])
ok(r and r['intervenants'].startswith('Ada Lovelace'), 'LOG13 : orateur repris', r and r['intervenants'])
ok(r and r['lieu'].startswith('Salle 3052, IRIF'), 'LOG13 : salle complétée par l\'adresse', r and r['lieu'])
r = m.convertir(f, evt(lieu='ENS Lyon'), aujourdhui)
ok(r and r['lieu'] == 'ENS Lyon', 'LOG13 : un autre établissement n\'est pas suivi de l\'adresse de Paris', r and r['lieu'])
r = m.convertir(f, evt(lieu='Salle 1 [[https://zoom.us/j/123|Zoom]]'), aujourdhui)
ok(r and r.get('visio') and 'zoom.us' in r.get('visio_citation', '') and '[[' not in r['lieu'], 'LOG13 : lien de visio relevé, lieu propre', r)

# LOG12 : une commune n'est pas prise pour une salle.
for v in ['Maisons-Alfort', 'Labège', 'Maison-Rouge', 'Labergement-Sainte-Marie', 'Sitesq']:
    ok(not sciencesconf.PAS_UNE_VILLE.match(v), f'LOG12 : « {v} » reste une ville')
for v in ['Salle 3052', 'Bât. A', 'Amphi B', 'Campus de la Doua', 'Université Lyon 2', '12 rue X']:
    ok(bool(sciencesconf.PAS_UNE_VILLE.match(v)), f'LOG12 : « {v} » n\'est pas une ville')

print(f'{echecs} échec(s).')
sys.exit(1 if echecs else 0)
