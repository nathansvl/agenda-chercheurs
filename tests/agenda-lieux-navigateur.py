"""Groupe « Lieux » de la colonne de l'agenda (11/12/2026), dans un vrai navigateur, à 1440 et 390 px (tiroir Menu).

Remplace les contrôles de l'encart K2 « Où ont lieu tes événements », retiré du haut de la liste.
Contrôles : plus d'encart ni de carte MapLibre chargée ; groupe Lieux visible, titre avec le picto trajet, une ligne par ville
triée par nombre décroissant, au plus 6 villes avant « + N autres » ; un clic filtre la liste sur la ville (fiches, nombre
annoncé, ligne marquée, valeur rappelée quand le groupe est replié) ; combinaison avec un type (les deux filtres tiennent, y
compris après la synchro avec le serveur) ; second clic et « Tous les lieux » montrent tout ; repli mémorisé ; survol d'une
fiche qui allume sa ville ; au téléphone, même parcours dans le tiroir ; aucun défilement de côté ; 0 erreur JavaScript.
Usage : python tests/agenda-lieux-navigateur.py <adresse du compte> [base, défaut http://localhost:4790]
  Serveur local lancé depuis la racine du dépôt avec MAIL_MODE=fichier (le code de connexion est lu dans .mails) ; le compte
  doit avoir au moins deux villes dans sa liste (tests/compte-essai.mjs puis un trajet assez large). Code de sortie 1 au
  moindre écart. Captures dans travail/captures-lieux/.
"""
import glob
import os
import re
import sys
import time

from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding='utf-8')
EMAIL = sys.argv[1]
B = sys.argv[2] if len(sys.argv) > 2 else 'http://localhost:4790'
SORTIE = os.path.join('travail', 'captures-lieux')
os.makedirs(SORTIE, exist_ok=True)
echecs = 0
erreurs = []


def ok(cond, quoi, detail=''):
    global echecs
    print(('ok    ' if cond else 'ÉCHEC ') + quoi + (f' : {detail}' if detail != '' else ''))
    if not cond:
        echecs += 1


def lire_code(depuis, delai=25):
    motif = '.mails/*' + re.sub(r'[^a-z0-9]', '_', EMAIL, flags=re.I) + '.txt'
    fin = time.time() + delai
    while time.time() < fin:
        c = [x for x in glob.glob(motif) if os.path.getmtime(x) >= depuis - 1]
        if c:
            texte = open(max(c, key=os.path.getmtime), encoding='utf-8').read()
            m = re.search(r'^\s*(\d{6})\s*$', texte, flags=re.M) or re.search(r'Objet : (\d{6})', texte)
            if m:
                return m.group(1)
        time.sleep(0.3)
    raise RuntimeError('aucun mail de connexion pour ' + EMAIL)


VISIBLES = "() => [...document.querySelectorAll('#resultats .evt[id]')].filter(e => e.getClientRects().length)"
DEBORDE = "() => document.documentElement.scrollWidth - innerWidth"


def villes_visibles(pg):
    return pg.evaluate(VISIBLES + ".map(e => e.dataset.ville)")


def parcours(pg, nom):
    """Parcours commun à l'ordinateur et au téléphone (tiroir déjà ouvert au téléphone)."""
    g = pg.locator('#pli-lieux')
    ok(g.count() == 1 and g.is_visible(), f'{nom} : groupe Lieux visible')
    titre = g.locator('summary')
    ok(titre.locator('svg.ico').count() == 1, f'{nom} : titre avec son picto')
    if not g.evaluate('d => d.open'):
        titre.click(); pg.wait_for_timeout(150)
    lignes = g.locator('.lieux-agenda a[data-filtre-ville]:not([data-filtre-ville=""])')
    nb = pg.evaluate("() => [...document.querySelectorAll('#pli-lieux .lieux-agenda a[data-filtre-ville]:not([data-filtre-ville=\"\"])')].map(a => ({ cle: a.dataset.filtreVille, n: Number(a.querySelector('.nb-sujet').textContent), vis: !!a.getClientRects().length }))")
    ok(len(nb) >= 2, f'{nom} : au moins deux villes', len(nb))
    # Sans sujet ni type choisi, le nombre affiché est celui qui ordonne : décroissant.
    ok(all(nb[i]['n'] >= nb[i + 1]['n'] for i in range(len(nb) - 1)), f'{nom} : villes par nombre décroissant', [x['n'] for x in nb])
    ok(sum(1 for x in nb if x['vis']) <= 6, f'{nom} : au plus 6 villes visibles', sum(1 for x in nb if x['vis']))
    if len(nb) > 6:
        plus = g.locator('[data-lieux-plus]')
        ok(plus.is_visible() and re.search(r'\d', plus.text_content() or ''), f'{nom} : « + N autres » présent', (plus.text_content() or '').strip())
        plus.click(); pg.wait_for_timeout(100)
        ok(all(pg.evaluate("() => [...document.querySelectorAll('#pli-lieux li[data-lieu-plus]')].map(li => !li.hidden)")), f'{nom} : « + N autres » déplie toutes les villes')
        plus.click(); pg.wait_for_timeout(100)
    # Clic sur la première ville (la plus fournie).
    nb_avant = pg.locator('#nb-resultats').text_content()
    badge = lambda: pg.evaluate("() => { const b = document.querySelector('.badge-menu'); return b && !b.hidden ? Number(b.textContent) : 0; }")
    badge_avant = badge()
    premiere = lignes.first
    cle = premiere.get_attribute('data-filtre-ville'); nom_ville = premiere.get_attribute('data-nom')
    n_ville = int(premiere.locator('.nb-sujet').text_content())
    premiere.click(); pg.wait_for_timeout(400)
    vis = villes_visibles(pg)
    ok(len(vis) > 0 and all(v == cle for v in vis), f'{nom} : la ville filtre la liste', f'{len(vis)} fiches, {cle}')
    ok(len(set(pg.evaluate(VISIBLES + ".map(e => e.id)"))) == n_ville, f'{nom} : autant de fiches que le nombre de la ligne', n_ville)
    texte_nb = pg.locator('#nb-resultats').text_content()
    ok(nom_ville in texte_nb and str(n_ville) in texte_nb, f'{nom} : le nombre annoncé dit la ville', texte_nb)
    ok(premiere.get_attribute('aria-current') == 'true' and premiere.get_attribute('aria-pressed') == 'true', f'{nom} : ligne de la ville marquée')
    ok(badge() == badge_avant + 1, f'{nom} : la pastille du bouton Menu compte la ville', f'{badge_avant} puis {badge()}')
    ok(g.locator('a[data-filtre-ville=""]').get_attribute('aria-current') is None, f'{nom} : « Tous les lieux » n\'est plus marqué')
    # Combinaison avec un type présent dans cette ville.
    type_ville = pg.evaluate(VISIBLES + ".map(e => e.dataset.type)[0]")
    lien_type = pg.locator(f'#pli-types .types-agenda a[data-type-cle="{type_ville}"]')
    pli_types = pg.locator('#pli-types')
    if not pli_types.evaluate('d => d.open'):
        pli_types.locator('summary').click(); pg.wait_for_timeout(150)
    lien_type.click(); pg.wait_for_timeout(300)
    def combine():
        v = pg.evaluate(VISIBLES + ".map(e => [e.dataset.ville, e.dataset.type])")
        return len(v) > 0 and all(x == [cle, type_ville] for x in v), len(v)
    c, n_c = combine()
    ok(c, f'{nom} : ville + type, tout de suite', f'{n_c} fiches, {cle} / {type_ville}')
    pg.wait_for_load_state('networkidle'); pg.wait_for_timeout(800)
    c, n_c = combine()
    ok(c, f'{nom} : ville + type, après la synchro', f'{n_c} fiches')
    ok(g.locator(f'a[data-filtre-ville="{cle}"]').get_attribute('aria-current') == 'true', f'{nom} : la ville reste choisie après la synchro')
    ok(nom_ville in pg.locator('#nb-resultats').text_content(), f'{nom} : le nombre dit encore la ville', pg.locator('#nb-resultats').text_content())
    ok(badge() == badge_avant + 2, f'{nom} : la pastille compte ville et type', badge())
    pg.screenshot(path=os.path.join(SORTIE, f'{nom}-ville-type.png'))
    # Retirer le type (« Tous les types ») : la ville tient seule.
    pg.locator('#pli-types .types-agenda a[data-type-cle=""]').click(); pg.wait_for_load_state('networkidle'); pg.wait_for_timeout(800)
    vis = villes_visibles(pg)
    ok(len(vis) == n_ville and all(v == cle for v in vis), f'{nom} : type retiré, la ville tient', len(vis))
    # Repliée, la rubrique rappelle la ville choisie.
    titre.click(); pg.wait_for_timeout(150)
    ok(nom_ville in (g.locator('[data-pli-valeur]').text_content() or ''), f'{nom} : repliée, la rubrique dit la ville', g.locator('[data-pli-valeur]').text_content())
    titre.click(); pg.wait_for_timeout(150)
    # Second clic : tout revient.
    g.locator(f'a[data-filtre-ville="{cle}"]').click(); pg.wait_for_timeout(300)
    ok(pg.locator('#resultats .evt.hors-ville').count() == 0, f'{nom} : second clic, tout revient')
    ok(pg.locator('#nb-resultats').text_content() == nb_avant, f'{nom} : le nombre revient', pg.locator('#nb-resultats').text_content())
    ok(g.locator('a[data-filtre-ville=""]').get_attribute('aria-current') == 'true', f'{nom} : « Tous les lieux » marqué')
    # « Tous les lieux » après une ville.
    g.locator(f'a[data-filtre-ville="{cle}"]').click(); pg.wait_for_timeout(200)
    g.locator('a[data-filtre-ville=""]').click(); pg.wait_for_timeout(200)
    ok(pg.locator('#resultats .evt.hors-ville').count() == 0, f'{nom} : « Tous les lieux » montre tout')
    b_fin = badge()
    ok(b_fin == badge_avant, f'{nom} : la pastille revient', f'{badge_avant} attendu, {b_fin} lu, {pg.evaluate("() => JSON.stringify(document.querySelector(`.badge-menu`).dataset)")}')
    ok(pg.evaluate(DEBORDE) <= 0, f'{nom} : rien ne défile de côté', pg.evaluate(DEBORDE))


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1440, 'height': 900})
    pg = ctx.new_page(); pg.set_default_timeout(30000)
    pg.on('pageerror', lambda e: erreurs.append(str(e)))
    pg.on('console', lambda m: erreurs.append(m.text) if m.type == 'error' else None)
    avant = time.time()
    pg.goto(B + '/'); pg.wait_for_load_state('networkidle'); pg.fill('input[name=email]', EMAIL); pg.locator('input[name=email]').press('Enter')
    pg.wait_for_selector('#code'); code = lire_code(avant); pg.wait_for_load_state('networkidle')
    with pg.expect_navigation(url=re.compile(r'/(agenda|bienvenue)')):
        pg.fill('#code', code)
    cartes = []
    pg.on('request', lambda r: cartes.append(r.url) if 'maplibre' in r.url else None)
    pg.goto(B + '/agenda', wait_until='networkidle')
    ok(pg.locator('[data-encart-villes], .k-puce, [data-encart-carte]').count() == 0, '1440 : plus d\'encart des villes au-dessus de la liste')
    ok(pg.locator('#pli-types').evaluate('(t) => t.nextElementSibling && t.nextElementSibling.id === "pli-lieux"'), '1440 : Lieux juste après Types')
    pg.locator('#pli-lieux').screenshot(path=os.path.join(SORTIE, '1440-groupe.png'))
    # Survol d'une fiche de la liste principale : sa ville s'allume dans la colonne.
    cle_survol = pg.evaluate("() => { const e = [...document.querySelectorAll('#resultats .evt[data-ville]')].find(e => e.dataset.ville && e.getClientRects().length && !e.closest('.section-voisins, .section-coeur, .section-loin, [data-section-echeances]') && document.querySelector('#pli-lieux a[data-filtre-ville=\"' + CSS.escape(e.dataset.ville) + '\"]')); if (!e) return null; e.scrollIntoView({ block: 'center' }); return [e.id, e.dataset.ville]; }")
    if cle_survol:
        pg.wait_for_timeout(200); pg.locator('#' + cle_survol[0]).hover(); pg.wait_for_timeout(250)
        allume = pg.evaluate("(c) => { const a = document.querySelector('#pli-lieux a[data-filtre-ville=\"' + CSS.escape(c) + '\"]'); const cachee = a.closest('li[hidden]'); return (cachee ? document.querySelector('[data-lieux-plus]') : a).classList.contains('lie'); }", cle_survol[1])
        ok(allume, '1440 : survol d\'une fiche, sa ville s\'allume', cle_survol[1])
        pg.mouse.move(5, 5); pg.evaluate('scrollTo(0, 0)')
    parcours(pg, '1440')
    # Repli mémorisé : replié, rechargé, il reste replié ; puis rouvert.
    pg.locator('#pli-lieux summary').click(); pg.wait_for_timeout(150)
    pg.reload(wait_until='networkidle')
    ok(not pg.locator('#pli-lieux').evaluate('d => d.open'), '1440 : repli mémorisé au rechargement')
    pg.locator('#pli-lieux summary').click(); pg.wait_for_timeout(150)
    ok(not cartes, '1440 : MapLibre jamais chargé sur l\'agenda', cartes[:2])
    pg.screenshot(path=os.path.join(SORTIE, '1440.png'))
    etat = ctx.storage_state()
    # Téléphone : le même groupe dans le tiroir Menu.
    tel = b.new_context(storage_state=etat, viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
    pt = tel.new_page(); pt.set_default_timeout(30000)
    pt.on('pageerror', lambda e: erreurs.append(str(e)))
    pt.on('console', lambda m: erreurs.append(m.text) if m.type == 'error' else None)
    pt.goto(B + '/agenda', wait_until='networkidle')
    ok(pt.evaluate(DEBORDE) <= 0, '390 : rien ne défile de côté (liste)', pt.evaluate(DEBORDE))
    pt.locator('[data-menu]').click(); pt.wait_for_timeout(500)
    ok(pt.locator('#tiroir #pli-lieux').count() == 1, '390 : groupe Lieux dans le tiroir')
    pt.locator('#pli-lieux').evaluate("x => x.scrollIntoView({ block: 'center' })"); pt.wait_for_timeout(200)
    hauteurs = pt.evaluate("() => [...document.querySelectorAll('#pli-lieux .lieux-agenda a, #pli-lieux [data-lieux-plus]')].filter(x => x.getClientRects().length).map(x => Math.round(x.getBoundingClientRect().height))")
    ok(min(hauteurs) >= 44, '390 : lignes de 44 px au moins dans le tiroir', hauteurs)
    pt.screenshot(path=os.path.join(SORTIE, '390-tiroir.png'))
    parcours(pt, '390')
    b.close()

ok(not erreurs, '0 erreur JavaScript', erreurs[:3])
print('ÉCHECS :', echecs)
sys.exit(1 if echecs else 0)
