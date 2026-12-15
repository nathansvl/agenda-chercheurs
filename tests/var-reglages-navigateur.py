"""Réglages du Var dans un vrai navigateur : grands domaines en accordéon (15/12/2026, retour de Nathan, règle H18).

Contrôles, à 390 et 1440 px : (1) aucune case à cocher pour un domaine, aucun texte « grand domaine » ; (2) toucher chaque
domaine déplie ses thèmes juste en dessous, dans l'écran, un seul ouvert à la fois, le retoucher replie ; (3) toucher un
thème ajoute sa pastille et le nombre du domaine, le retoucher les retire ; (4) clavier : Entrée ouvre, Tab mène aux
thèmes, Espace en prend un ; (5) un domaine choisi dans la liste du champ, ou un mot trop général tapé puis Entrée,
ouvre le domaine au lieu d'un message ; (6) Enregistrer garde les thèmes pris, les passions et le domaine d'un ancien
profil ; aucune erreur JavaScript.
Usage : python tests/var-reglages-navigateur.py [port]   (serveur lancé, hôte var.localhost ; code de sortie 1 au moindre écart)
"""
import json
import sys
import urllib.parse

from playwright.sync_api import sync_playwright

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 4801
BASE = f'http://var.localhost:{PORT}'
echecs = 0


def ok(cond, quoi):
    global echecs
    print(('ok    ' if cond else 'ÉCHEC ') + quoi)
    if not cond:
        echecs += 1


def lire_profil(v):
    while v and not v.startswith('{'):
        v = urllib.parse.unquote(v)
    return json.loads(v)


ancien = {'commune': '83069', 'interets': ['musique', 'sport.escalade'], 'passions': ['Brassens'], 'fait': True}
with sync_playwright() as p:
    nav = p.chromium.launch()
    for largeur, hauteur in ((390, 844), (1440, 900)):
        ctx = nav.new_context(viewport={'width': largeur, 'height': hauteur})
        ctx.add_cookies([{'name': 'aa_var', 'value': urllib.parse.quote(json.dumps(ancien)), 'url': BASE}])
        page = ctx.new_page()
        erreurs = []
        page.on('pageerror', lambda e: erreurs.append(str(e)))
        page.goto(BASE + '/reglages')
        page.wait_for_selector('[data-dom]')
        fs = page.locator('#interets')
        texte = fs.inner_text().lower()
        ok(fs.locator('input[type=checkbox]').count() == 0, f'{largeur} px : aucune case à cocher de domaine')
        ok('grand domaine' not in texte and 'ne compte' not in texte, f'{largeur} px : aucun texte « grand domaine »')
        doms = page.locator('[data-dom]')
        n = doms.count()
        ok(n == 24, f'{largeur} px : 24 domaines ({n})')
        # (2) Chaque domaine : déplié dessous, dans l'écran, seul ouvert.
        hors = []
        for i in range(n):
            b = doms.nth(i)
            b.click()
            page.wait_for_timeout(700)
            pan = page.locator('#' + b.get_attribute('aria-controls'))
            rb = b.bounding_box()
            rp = pan.bounding_box()
            ouverts = page.locator('[data-dom][aria-expanded=true]').count()
            premier = pan.locator('.mi-prop').first.bounding_box() if pan.locator('.mi-prop').count() else None
            if not (b.get_attribute('aria-expanded') == 'true' and ouverts == 1 and rp and rp['y'] >= rb['y'] + rb['height'] - 4
                    and premier and 0 <= premier['y'] and premier['y'] + premier['height'] <= hauteur):
                hors.append((b.get_attribute('data-dom'), b.get_attribute('aria-expanded'), ouverts, rb and round(rb['y']), rp and round(rp['y']), premier and round(premier['y'])))
        ok(not hors, f'{largeur} px : chaque domaine déplie ses thèmes juste dessous, dans l\'écran, un seul ouvert {hors[:4]}')
        b = doms.last
        b.click()
        page.wait_for_timeout(300)
        ok(b.get_attribute('aria-expanded') == 'false' and page.locator('[data-dom][aria-expanded=true]').count() == 0, f'{largeur} px : retoucher replie')
        # (3) Un thème pris et rendu.
        musique = page.locator('[data-dom="musique"]')
        musique.click()
        page.wait_for_timeout(300)
        code = page.locator('#rg-interets-dom-musique .mi-prop[aria-pressed=false]').first.get_attribute('data-code')
        th = page.locator(f'#rg-interets-dom-musique .mi-prop[data-code="{code}"]')
        avant = musique.locator('[data-dom-n]').inner_text()
        th.click()
        ok(th.get_attribute('aria-pressed') == 'true' and page.locator(f'[data-pastilles] input[name=interets][value="{code}"]').count() == 1,
           f'{largeur} px : thème {code} pris, pastille ajoutée')
        apres = musique.locator('[data-dom-n]').inner_text()
        chiffre = lambda t: int(''.join(c for c in t if c.isdigit()) or 0)
        ok(chiffre(apres) == chiffre(avant) + 1, f'{largeur} px : nombre du domaine {avant!r} vers {apres!r}')
        th.click()
        ok(th.get_attribute('aria-pressed') == 'false' and page.locator(f'[data-pastilles] input[name=interets][value="{code}"]').count() == 0,
           f'{largeur} px : retouché, pastille retirée')
        th.click()  # gardé pour l'enregistrement
        musique.click()
        page.wait_for_timeout(300)
        # (4) Clavier.
        sport = page.locator('[data-dom="sport"]')
        sport.focus()
        page.keyboard.press('Enter')
        page.wait_for_timeout(300)
        page.keyboard.press('Tab')
        while page.evaluate('document.activeElement.getAttribute("aria-pressed")') == 'true':
            page.keyboard.press('Tab')
        actif = page.evaluate('document.activeElement.closest("#rg-interets-dom-sport") ? document.activeElement.dataset.code : null')
        ok(sport.get_attribute('aria-expanded') == 'true' and actif, f'{largeur} px : Entrée ouvre, Tab mène au premier thème ({actif})')
        page.keyboard.press('Space')
        ok(page.locator(f'[data-pastilles] input[name=interets][value="{actif}"]').count() == 1, f'{largeur} px : Espace prend le thème')
        page.keyboard.press('Space')
        sport.click()
        page.wait_for_timeout(300)
        # (5) Domaine par le champ, puis mot général et Entrée.
        champ = page.locator('[data-saisie]')
        champ.fill('concerts et mus')
        page.wait_for_timeout(1200)
        o = page.locator('[data-suggestions] [role=option]', has_text='Concerts et musique')
        if o.count():
            o.first.click()
        page.wait_for_timeout(500)
        note = page.locator('[data-rien]')
        r = musique.bounding_box()
        ok(musique.get_attribute('aria-expanded') == 'true' and (note.count() == 0 or not note.is_visible()) and 0 <= r['y'] < hauteur,
           f'{largeur} px : domaine choisi dans la liste, il s\'ouvre à l\'écran, sans message')
        musique.click()
        page.wait_for_timeout(300)
        champ.fill('sport')
        page.wait_for_timeout(900)
        champ.press('Enter')
        page.wait_for_timeout(500)
        ok(sport.get_attribute('aria-expanded') == 'true' and page.locator('[data-pastilles] input[name=passions][value="sport"]').count() == 0,
           f'{largeur} px : « sport » + Entrée ouvre le domaine, rien d\'ajouté')
        # (6) Enregistrer.
        page.locator('.rg-envoi button').click()
        page.wait_for_load_state('networkidle')
        cookie = next((c for c in ctx.cookies() if c['name'] == 'aa_var'), None)
        prof = lire_profil(cookie['value']) if cookie else {}
        ok(code in prof.get('interets', []) and 'musique' in prof.get('interets', []) and 'sport.escalade' in prof.get('interets', [])
           and 'Brassens' in prof.get('passions', []), f'{largeur} px : enregistré {prof.get("interets")} {prof.get("passions")}')
        ok(not erreurs, f'{largeur} px : aucune erreur JavaScript {erreurs[:2]}')
        ctx.close()
    nav.close()

print(f'\n{echecs} ÉCHEC(S)' if echecs else '\nTout est bon.')
sys.exit(1 if echecs else 0)
