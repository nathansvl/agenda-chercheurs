"""Parcours complet d'une personne, en local (MAIL_MODE=fichier).
Usage : python tests/parcours.py [url] ; code de sortie 1 au moindre échec.
Inscription par lien, profil, agenda (4 vues), avis, réglages, abonnement iCal, export, suppression.
Contrôle aussi : erreurs JavaScript, débordement horizontal à 390 px, langues fr/de/en."""
import sys, os, glob, re, time, json, urllib.request
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4790'
RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAILS = os.path.join(RACINE, '.mails')
echecs = []
def ok(cond, msg):
    print(('ok    ' if cond else 'ÉCHEC ') + msg)
    if not cond: echecs.append(msg)

def dernier_lien(email, avant):
    for _ in range(40):
        fichiers = [f for f in glob.glob(os.path.join(MAILS, '*.txt')) if os.path.getmtime(f) > avant]
        for f in sorted(fichiers, key=os.path.getmtime, reverse=True):
            t = open(f, encoding='utf-8').read()
            if email in t:
                m = re.search(r'(https?://\S+)', t)
                if m: return m.group(1)
        time.sleep(0.5)
    return None

with sync_playwright() as p:
    nav = p.chromium.launch()
    for i, (largeur, nom) in enumerate([(1280, 'bureau'), (390, 'telephone')]):
        if i: time.sleep(61)  # limite de 3 liens de connexion par minute et par adresse IP
        ctx = nav.new_context(viewport={'width': largeur, 'height': 900}, locale='fr-FR')
        page = ctx.new_page(); erreurs = []
        page.on('pageerror', lambda e: erreurs.append(str(e)))
        email = f'testeur.{nom}.{int(time.time())}@exemple.org'
        print(f'\n== {nom} ({largeur} px) ==')

        page.goto(BASE + '/')
        ok('Les rencontres' in page.inner_text('h1'), 'accueil en français')
        avant = time.time()
        page.fill('#email', email); page.click('button[type=submit]')
        ok('boîte mail' in page.inner_text('h1'), 'confirmation d\'envoi du lien')
        lien = dernier_lien(email, avant)
        ok(bool(lien), 'mail de connexion reçu avec un lien')
        if not lien: break
        lien = lien.replace('http://localhost:4321', BASE)
        page.goto(lien); page.wait_for_load_state('networkidle')
        ok('/bienvenue' in page.url, 'nouvelle personne dirigée vers le profil en deux minutes')

        page.fill('#discipline', 'droit public')
        page.fill('#mots', 'droit de l\'environnement\ndémocratie\nÉtats-Unis\nPalestine')
        page.fill('#depart', 'Saint-Étienne Châteaucreux')
        page.check('input[name=transport][value=train]')
        page.select_option('#temps_max', '120')
        page.click('form[action="/bienvenue"] button.bouton:not(.discret)')
        page.wait_for_load_state('networkidle')
        ok('/agenda' in page.url, 'profil enregistré, arrivée sur l\'agenda')
        nb = page.locator('li.evt').count()
        ok(nb > 0, f'agenda rempli ({nb} événements)')
        ok(page.locator('.pourquoi mark').count() > 0, 'chaque événement dit pourquoi il est là')

        # Avis
        if nb:
            b = page.locator('li.evt').first.locator('button.jyvais')
            b.click(); page.wait_for_timeout(800)
            ok(b.get_attribute('aria-pressed') == 'true', 'avis « J\'y vais » enregistré sans rechargement')
            page.reload()
            ok(page.locator('li.evt').first.locator('button.jyvais').get_attribute('aria-pressed') == 'true', 'avis conservé après rechargement')

        for vue in ['calendrier', 'carte', 'loin']:
            page.goto(BASE + f'/agenda?vue={vue}'); page.wait_for_load_state('networkidle')
            ok(page.locator('.vues a[aria-current=page]').count() == 1, f'vue {vue} affichée')
        page.wait_for_timeout(1500)

        # Réglages et abonnement
        page.goto(BASE + '/reglages')
        ok(page.input_value('#discipline') == 'droit public', 'réglages relus')
        ok(page.input_value('#depart').startswith('Saint-Étienne (Loire)'), f"point de départ retenu : la commune ({page.input_value('#depart')})")
        ok(page.locator('ul.compte li').count() >= 4, "chaque sujet indique ce qu'il trouve")
        page.click('form[action="/reglages#abonnement"] button')
        adresse = page.locator('#adresse-agenda').input_value()
        ok(adresse.endswith('.ics'), 'adresse d\'abonnement affichée une fois')
        ics = page.request.get(adresse.replace('http://localhost:4790', BASE))
        ok(ics.status == 200 and 'BEGIN:VCALENDAR' in ics.text(), 'abonnement iCal lisible')
        ok(nb == 0 or 'BEGIN:VEVENT' in ics.text(), 'l\'abonnement contient l\'événement choisi')
        faux = page.request.get(BASE + '/api/agenda/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.ics')
        ok(faux.status == 404, 'adresse d\'abonnement inventée refusée')

        # Langues
        for l, mot in [('de', 'Einstellungen'), ('en', 'Settings'), ('fr', 'Réglages')]:
            page.goto(BASE + f'/reglages?lang={l}')
            ok(mot in page.inner_text('h1'), f'interface en {l}')

        # Débordement horizontal
        for chemin in ['/agenda', '/reglages', '/comment-ca-marche', '/qui-est-derriere', '/retours']:
            page.goto(BASE + chemin)
            sw = page.evaluate('document.documentElement.scrollWidth')
            ok(sw <= largeur, f'pas de défilement horizontal sur {chemin} ({sw} px)')

        # Question depuis une fonction
        page.goto(BASE + '/agenda')
        page.locator('details.question summary').last.click()
        page.locator('details.question textarea').last.fill('Test automatique : une question')
        url_avant = page.url
        page.locator('details.question button').last.click()
        page.wait_for_timeout(1500)
        ok(page.url == url_avant, 'la question part sans quitter la page')
        ok(page.locator('details.question .etat').last.inner_text().strip() != '', 'confirmation de la question affichée sur place')
        page.goto(BASE + '/retours')
        ok('Test automatique' in page.content(), 'question visible dans « Mes questions et retours »')

        # Export
        with page.expect_download() as tel:
            page.goto(BASE + '/reglages'); page.click('a[href="/api/export"]')
        donnees = json.load(open(tel.value.path(), encoding='utf-8'))
        ok(donnees['compte']['email'] == email and len(donnees['mots_cles']) == 4, 'export complet de ses données')

        # Suppression
        page.fill('#confirmer', 'SUPPRIMER'); page.click('form[action="/api/supprimer"] button')
        page.wait_for_load_state('networkidle')
        page.goto(BASE + '/agenda')
        ok(page.url.rstrip('/') == BASE.rstrip('/') or page.url.endswith('/'), 'après suppression, plus de session')
        ics2 = page.request.get(adresse.replace('http://localhost:4790', BASE))
        ok(ics2.status == 404, 'après suppression, l\'abonnement ne répond plus')

        ok(not erreurs, f'aucune erreur JavaScript ({erreurs[:2]})')
        ctx.close()
    nav.close()

print(f'\n{len(echecs)} échec(s)' if echecs else '\nParcours complet : tout passe.')
sys.exit(1 if echecs else 0)
