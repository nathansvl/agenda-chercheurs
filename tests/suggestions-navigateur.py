"""Suggestions de sujets (C1, C2, 11/12/2026) dans un vrai navigateur, à 1440 et 390 px : accueil (écran des sujets) et réglages.

Contrôles : la phrase de conseil sous les sujets ; dès le premier sujet, un bloc « Pour t'inspirer » avec des groupes titrés
par leur provenance ; chaque terme proposé annonce un nombre d'événements > 0 ; un clic l'ajoute aux pastilles et de
nouvelles suggestions suivent ; un sujet retiré n'est plus proposé ; rien ne défile de côté ; 0 erreur JavaScript.
Avec --avant, la page est montrée comme avant ce lot (suggestions retirées de la réponse, phrase masquée) pour les captures.
Usage : python tests/suggestions-navigateur.py <adresse neuve @exemple.org> <adresse du compte d'essai> [base] [--avant]
  Serveur local avec MAIL_MODE=fichier (le code de connexion est lu dans .mails). Le premier compte doit être neuf (il passe
  par l'accueil), le second avoir un profil (tests/compte-essai.mjs). Captures dans travail/captures-suggestions/.
"""
import glob
import json
import os
import re
import sys
import time

from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding='utf-8')
args = [a for a in sys.argv[1:] if not a.startswith('--')]
AVANT = '--avant' in sys.argv
NEUF, ESSAI = args[0], args[1]
B = args[2] if len(args) > 2 else 'http://localhost:4790'
SORTIE = os.path.join('travail', 'captures-suggestions')
os.makedirs(SORTIE, exist_ok=True)
PREFIXE = 'avant-' if AVANT else 'apres-'
echecs = 0
erreurs = []


def ok(cond, quoi, detail=''):
    global echecs
    print(('ok    ' if cond else 'ÉCHEC ') + quoi + (f' : {detail}' if detail != '' else ''))
    if not cond:
        echecs += 1


def lire_code(email, depuis, delai=30):
    motif = '.mails/*' + re.sub(r'[^a-z0-9]', '_', email, flags=re.I) + '.txt'
    fin = time.time() + delai
    while time.time() < fin:
        c = [x for x in glob.glob(motif) if os.path.getmtime(x) >= depuis - 1]
        if c:
            texte = open(max(c, key=os.path.getmtime), encoding='utf-8').read()
            m = re.search(r'^\s*(\d{6})\s*$', texte, flags=re.M) or re.search(r'Objet : (\d{6})', texte)
            if m:
                return m.group(1)
        time.sleep(0.3)
    raise RuntimeError('aucun mail de connexion pour ' + email)


def connecter(pg, email):
    avant = time.time()
    pg.goto(B + '/'); pg.wait_for_load_state('networkidle')
    pg.fill('input[name=email]', email); pg.locator('input[name=email]').press('Enter')
    pg.wait_for_selector('#code'); code = lire_code(email, avant)
    with pg.expect_navigation(url=re.compile(r'/(agenda|bienvenue)')):
        pg.fill('#code', code)
    pg.wait_for_load_state('networkidle')


def sans_suggestions(route):
    """Mode --avant : la réponse de /api/compter sans le champ suggestions (comportement d'avant ce lot)."""
    r = route.fetch()
    try:
        j = r.json(); j.pop('suggestions', None)
        route.fulfill(response=r, body=json.dumps(j), headers={**r.headers, 'content-type': 'application/json'})
    except Exception:
        route.fulfill(response=r)


def attendre_inspi(pg, delai=20000):
    if AVANT:
        pg.wait_for_timeout(2500); return False
    try:
        pg.wait_for_selector('.etq-inspi:not([hidden]) .etq-inspi-terme', timeout=delai); return True
    except Exception:
        return False


def termes(pg):
    return pg.evaluate("() => [...document.querySelectorAll('.etq-inspi .etq-inspi-terme')].map(b => b.textContent.trim())")


def proposes(pg):
    return [x.lower() for x in pg.evaluate("() => [...document.querySelectorAll('.etq-inspi .etq-inspi-terme')].map(b => b.dataset.terme)")]


def pastilles(pg):
    return pg.evaluate("() => [...document.querySelectorAll('[data-etiquettes=sujets] li.etq .etq-texte')].map(x => x.textContent.trim().toLowerCase())")


def ajouter_sujet(pg, texte):
    champ = pg.locator('#mots-saisie')
    # Attendre la réponse de /api/compter qui suit l'ajout (et non celle du chargement de la page).
    with pg.expect_response(lambda r: '/api/compter' in r.url and r.request.method == 'POST', timeout=60000):
        champ.fill(texte); champ.press('Enter'); pg.wait_for_timeout(300)
    # La liste du lexique peut garder le focus : Entrée ajoute le texte tapé ou la première proposition.
    if texte.lower() not in pastilles(pg):
        champ.fill(texte); pg.locator('[data-etiquettes=sujets] .etq-saisie button').click(); pg.wait_for_timeout(300)


DEBORDE = "() => document.documentElement.scrollWidth - innerWidth"


def controles(pg, nom, capture):
    vus = attendre_inspi(pg)
    if AVANT:
        pg.screenshot(path=os.path.join(SORTIE, PREFIXE + capture + '.png'), full_page=False)
        return
    ok(vus, f'{nom} : bloc « Pour t\'inspirer » affiché dès le premier sujet')
    ok(pg.locator('.etq-conseil').count() == 1 and len(pg.locator('.etq-conseil').inner_text()) > 40, f'{nom} : phrase de conseil sous les sujets')
    sources = pg.evaluate("() => [...document.querySelectorAll('.etq-inspi-src')].map(x => x.textContent.trim())")
    ok(len(sources) >= 2 and all(sources), f'{nom} : groupes titrés par leur provenance', ' | '.join(sources))
    t = termes(pg)
    nombres = [int(m.group(1)) for x in t for m in [re.search(r'\((\d+)\)\s*$', x)] if m]
    ok(len(t) >= 3 and len(nombres) == len(t) and min(nombres) > 0, f'{nom} : chaque terme annonce des événements à venir', ' ; '.join(t[:12]))
    ok(not any(re.search(r'[—·]', x) for x in t + sources), f'{nom} : ni tiret cadratin ni point médian')
    ok(pg.evaluate(DEBORDE) <= 0, f'{nom} : rien ne défile de côté', pg.evaluate(DEBORDE))
    pg.locator('.etq-inspi').scroll_into_view_if_needed()
    pg.screenshot(path=os.path.join(SORTIE, PREFIXE + capture + '.png'), full_page=False)
    # Un clic ajoute le terme, et la suite des suggestions part de lui.
    premier = pg.locator('.etq-inspi .etq-inspi-terme').first
    terme = premier.get_attribute('data-terme')
    avant = termes(pg)
    premier.click()
    pg.wait_for_function("(a) => { const t = [...document.querySelectorAll('.etq-inspi .etq-inspi-terme')].map(b => b.textContent.trim()); return t.length && t.join('|') !== a; }", arg='|'.join(avant), timeout=20000)
    ok(terme.lower() in pastilles(pg), f'{nom} : le terme cliqué devient une pastille', terme)
    ok(terme.lower() not in proposes(pg), f'{nom} : il n\'est plus proposé')
    pg.locator('.etq-inspi').scroll_into_view_if_needed()
    pg.screenshot(path=os.path.join(SORTIE, PREFIXE + capture + '-suite.png'), full_page=False)
    # Retiré : jamais reproposé.
    pg.locator(f'[data-etiquettes=sujets] li.etq[data-cle] .etq-retirer').last.click(); pg.wait_for_timeout(2500)
    ok(terme.lower() not in proposes(pg), f'{nom} : un sujet retiré n\'est pas reproposé')


with sync_playwright() as p:
    nav = p.chromium.launch()
    for largeur, hauteur in [(1440, 900), (390, 844)]:
        nom = str(largeur)
        ctx = nav.new_context(viewport={'width': largeur, 'height': hauteur}, locale='fr-FR', device_scale_factor=2 if largeur < 500 else 1)
        pg = ctx.new_page(); pg.set_default_timeout(30000)
        pg.on('pageerror', lambda e: erreurs.append(str(e)))
        pg.on('console', lambda m: erreurs.append(m.text) if m.type == 'error' and 'favicon' not in m.text and 'Failed to load resource' not in m.text else None)
        pg.on('response', lambda r: erreurs.append(f'{r.status} {r.url}') if r.status >= 400 else None)
        if AVANT:
            pg.route('**/api/compter', sans_suggestions)
            pg.add_init_script("document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '.etq-conseil{display:none!important}'; document.head.appendChild(s); });")
        # 1. Accueil : compte neuf, écran des sujets.
        connecter(pg, NEUF.replace('@', f'.{largeur}@'))
        pg.goto(B + '/bienvenue?etape=sujets', wait_until='networkidle')
        if not AVANT:
            ok(pg.locator('.etq-inspi:not([hidden])').count() == 0, f'{nom} accueil : rien de proposé avant le premier sujet')
        ajouter_sujet(pg, "droit de l'environnement")
        controles(pg, nom + ' accueil', f'S-accueil-{largeur}')
        # 2. Réglages : compte d'essai avec profil (huit sujets).
        ctx.clear_cookies()
        connecter(pg, ESSAI)
        pg.goto(B + '/reglages#sujets', wait_until='networkidle')
        pg.locator('[data-etiquettes=sujets]').scroll_into_view_if_needed()
        try:
            # Un sujet différent par largeur : les réglages s'enregistrent au fil de la saisie (le premier passage le garde).
            ajouter_sujet(pg, 'justice climatique' if largeur > 500 else "droit de l'eau")
        except Exception as e:
            pg.screenshot(path=os.path.join(SORTIE, 'echec-reglages.png')); print('URL', pg.url, pastilles(pg)); raise
        controles(pg, nom + ' réglages', f'S-reglages-{largeur}')
        ctx.close()
    nav.close()

ok(not erreurs, '0 erreur JavaScript', ' | '.join(erreurs[:5]))
print(f'\n{echecs} écart(s)')
sys.exit(1 if echecs else 0)
