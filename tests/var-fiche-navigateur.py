"""Fiche d'une sortie dans l'agenda du Var, dans un vrai navigateur (09/12/2026), à 390 et 1440 px.

Contrôles : aucune erreur JavaScript ; toucher le titre déplie la fiche SUR PLACE (aucune navigation), au doigt, à la souris
et au clavier (Tab puis Entrée, puis Espace pour replier) ; la fiche dépliée montre « Page de l'événement » qui s'ouvre dans
un nouvel onglet ; rien sous 16 px dans la fiche ; liens et boutons de 44 px de haut au moins ; aucun défilement
horizontal ; jamais « non communiqué ». Captures dans travail/captures-fiche/.
Usage : python tests/var-fiche-navigateur.py [port]   (serveur lancé, hôte var.localhost ; code de sortie 1 au moindre écart)
"""
import json
import os
import sys
import urllib.parse

from playwright.sync_api import sync_playwright

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 4797
URL = f'http://var.localhost:{PORT}/'
PROFIL = urllib.parse.quote(json.dumps({'commune': '83069', 'trajet': 60, 'fait': True}))
SORTIE = os.path.join('travail', 'captures-fiche')
os.makedirs(SORTIE, exist_ok=True)
echecs = 0


def ok(cond, quoi):
    global echecs
    print(('ok    ' if cond else 'ÉCHEC ') + quoi)
    if not cond:
        echecs += 1


MESURE = """(art) => {
  const tailles = [...art.querySelectorAll('*')].filter(n => n.offsetParent !== null && [...n.childNodes].some(c => c.nodeType === 3 && c.textContent.trim()))
    .map(n => parseFloat(getComputedStyle(n).fontSize));
  const cibles = [...art.querySelectorAll('a, button')].filter(n => n.offsetParent !== null).map(n => n.getBoundingClientRect().height);
  return { mini: Math.min(...tailles), cible: Math.min(...cibles), texte: art.innerText };
}"""

with sync_playwright() as p:
    nav = p.chromium.launch(args=['--host-resolver-rules=MAP var.localhost 127.0.0.1'])
    for largeur, toucher in ((390, True), (1440, False)):
        ctx = nav.new_context(viewport={'width': largeur, 'height': 900}, has_touch=toucher, is_mobile=toucher,
                              device_scale_factor=2 if toucher else 1)
        ctx.add_cookies([{'name': 'aa_var', 'value': PROFIL, 'url': URL}])
        page = ctx.new_page()
        erreurs = []
        page.on('pageerror', lambda e: erreurs.append(str(e)))
        page.goto(URL, wait_until='networkidle')
        nom = f'{largeur} px'
        cartes = page.locator('article.sortie:visible')
        ok(cartes.count() > 0, f'{nom} : des sorties affichées ({cartes.count()})')
        carte = cartes.first
        bouton = carte.locator('.s-deplier')
        volet = carte.locator('[data-volet]')
        ok(bouton.get_attribute('aria-expanded') == 'false' and volet.is_hidden(), f'{nom} : fiche repliée au chargement')
        # Épure du 09/12/2026 (GOUT-NATHAN H17) : repliée, une sortie tient en trois rangées au plus (titre, phrase, faits),
        # sans picto, sans étiquette de couleur ni « Pour vous » dans la liste.
        replie = page.evaluate("""() => { const a = [...document.querySelectorAll('article.sortie')].filter(x => x.offsetParent !== null);
          return { rangs: Math.max(...a.map(x => [...x.querySelector('.s-ligne').children].filter(c => c.offsetParent !== null).length)),
                   pictos: a.filter(x => x.querySelector('.s-ligne svg')).length, etiquettes: a.filter(x => x.querySelector('.s-ligne .type-var, .s-ligne .pourquoi')).length,
                   faits: a.filter(x => x.querySelector('.s-ligne .s-faits')?.innerText.trim()).length, n: a.length }; }""")
        ok(replie['rangs'] <= 3 and replie['pictos'] == 0 and replie['etiquettes'] == 0 and replie['faits'] == replie['n'],
           f"{nom} : sortie repliée en 3 rangées au plus, ligne de faits partout, ni picto ni étiquette ({replie})")
        adresse = page.url
        if toucher:
            bouton.tap()
        else:
            bouton.click()
        ok(page.url == adresse, f'{nom} : toucher le titre ne quitte pas la page')
        ok(bouton.get_attribute('aria-expanded') == 'true' and volet.is_visible(), f'{nom} : le titre déplie la fiche sur place')
        lien = volet.locator('a.s-page')
        ok(lien.get_attribute('target') == '_blank' and 'page de l' in lien.inner_text().lower(), f'{nom} : « {lien.inner_text().strip()} » en nouvel onglet')
        m = carte.evaluate(MESURE)
        ok(m['mini'] >= 16, f"{nom} : aucun texte sous 16 px dans la fiche (plus petit : {m['mini']} px)")
        ok(m['cible'] >= 44, f"{nom} : liens et boutons de 44 px au moins (plus petit : {m['cible']:.0f} px)")
        ok('communiqu' not in m['texte'].lower(), f'{nom} : jamais « non communiqué »')
        ok(volet.locator('.s-source').is_visible() and volet.locator('.s-bouton').count() == 1, f'{nom} : fiche dépliée : la source et un seul bouton principal')
        carte.screenshot(path=os.path.join(SORTIE, f'fiche-{largeur}-ouverte.png'))
        bouton.click() if not toucher else bouton.tap()
        ok(volet.is_hidden() and bouton.get_attribute('aria-expanded') == 'false', f'{nom} : second toucher replie la fiche')
        # Clavier : Tab jusqu'au titre, Entrée déplie, Espace replie.
        b2 = cartes.nth(1).locator('.s-deplier') if cartes.count() > 1 else bouton
        b2.focus()
        page.keyboard.press('Enter')
        ok(b2.get_attribute('aria-expanded') == 'true', f'{nom} : Entrée déplie au clavier')
        page.keyboard.press('Space')
        ok(b2.get_attribute('aria-expanded') == 'false', f'{nom} : Espace replie au clavier')
        # Toutes les fiches dépliées : contrôles sur l'ensemble.
        page.evaluate("document.querySelectorAll('.s-deplier[aria-expanded=\"false\"]').forEach(b => b.click())")
        larg = page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')
        ok(larg <= 0, f'{nom} : aucun défilement horizontal, toutes fiches ouvertes ({larg} px)')
        tout = page.evaluate("[...document.querySelectorAll('article.sortie')].map(a => a.innerText).join(' ')").lower()
        ok('communiqu' not in tout, f'{nom} : jamais « non communiqué » dans toutes les fiches')
        stats = page.evaluate("""() => { const a = [...document.querySelectorAll('article.sortie')];
          return { n: a.length, pratique: a.filter(x => x.querySelector('.s-pratique')).length, resume: a.filter(x => x.querySelector('.s-resume')).length,
                   themes: a.filter(x => x.querySelector('.s-themes')).length, resa: a.filter(x => /réservation|entrée libre/i.test(x.querySelector('.s-pratique')?.innerText ?? '')).length }; }""")
        print(f"      {nom} : {stats['n']} fiches, ligne pratique {stats['pratique']}, résumé {stats['resume']}, centres d'intérêt {stats['themes']}, réservation {stats['resa']}")
        page.screenshot(path=os.path.join(SORTIE, f'agenda-{largeur}.png'), full_page=False)
        ok(not erreurs, f'{nom} : 0 erreur JavaScript ({erreurs[:2]})')
        ctx.close()
    nav.close()

print(f'\n{echecs} écart(s)')
sys.exit(1 if echecs else 0)
