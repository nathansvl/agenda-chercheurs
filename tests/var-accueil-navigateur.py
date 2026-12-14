"""Accueil et panneau du Var dans un vrai navigateur (10/12/2026, P2 et P7 de la passe 2 à l'aveugle).

Contrôles : (0) la question 2 (mur d'intérêts, 14/12/2026) refuse Continuer sous cinq intérêts précis ; (1) l'accueil pas à pas propose le temps de route sur l'écran du lieu de départ, sans écran de plus ; (2) les
jours et moments cochés à la question 4 (week-end et mercredi, journée et soirée ; puis week-end et semaine, journée) se
retrouvent cochés dans les réglages, avec le temps de route ; (3) l'agenda ne montre aucune sortie au-delà du temps choisi
(trajet connu) ; (4) toucher un intérêt dans le panneau ne cache aucune sortie et met en tête celles qui y répondent ;
(5) « Voir la sortie » / « Voir les N sorties » accordé ; aucune erreur JavaScript.
Usage : python tests/var-accueil-navigateur.py [port]   (serveur lancé, hôte var.localhost ; code de sortie 1 au moindre écart)
"""
import sys

from playwright.sync_api import sync_playwright

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 4801
BASE = f'http://var.localhost:{PORT}'
echecs = 0


def ok(cond, quoi):
    global echecs
    print(('ok    ' if cond else 'ÉCHEC ') + quoi)
    if not cond:
        echecs += 1


def accueil(page, lieu, trajet, quand, interets=()):
    page.goto(BASE + '/bienvenue')
    page.locator('.bv-q[data-etape="0"] input[type=text]').first.fill(lieu)
    page.wait_for_timeout(600)
    sugg = page.locator('[role=option]').first
    if sugg.count():
        sugg.click()
    q0 = page.locator('.bv-q[data-etape="0"]')
    ok(q0.locator('input[name=trajetMax]').count() == 4, f'{lieu} : le temps de route est sur l\'écran du départ (4 choix)')
    q0.locator(f'input[name=trajetMax][value="{trajet}"]').check()
    q0.locator('[data-suivant]').click()
    # Question 2 : le mur d'intérêts (14/12/2026) ; Continuer reste refusé sous cinq intérêts précis.
    q1 = page.locator('.bv-q[data-etape="1"]')
    q1.locator('[data-mi-continuer]').click(force=True)
    ok(q1.is_visible() and q1.locator('[data-mi-alerte]').inner_text().startswith('Encore 5'), f'{lieu} : Continuer refusé sans intérêt précis, avec ce qui manque')
    for nom in interets:
        b = q1.locator('.mi-mur .mi-prop[aria-pressed=false]', has_text=nom)
        if b.count():
            b.first.click()
    while page.evaluate('VarMurEtat.nombre()') < 5:
        q1.locator('.mi-mur > .mi-prop[data-code][aria-pressed=false]').first.click()
    q1.locator('[data-suivant]').click()
    page.locator('.bv-q[data-etape="2"] [data-enfants-non]').check(force=True)
    page.locator('.bv-q[data-etape="2"] [data-suivant]').click()
    q3 = page.locator('.bv-q[data-etape="3"]')
    for v in quand:
        q3.locator(f'input[name=quand][value="{v}"]').check(force=True)
    page.locator('[data-voir]').click()
    page.wait_for_load_state('networkidle')


with sync_playwright() as p:
    nav = p.chromium.launch(args=['--host-resolver-rules=MAP var.localhost 127.0.0.1'])
    for lieu, trajet, quand, jours_attendus, moments_attendus in (
        ('Le Lavandou', 45, ('we', 'mer', 'journee', 'soir'), {'0', '3', '6'}, {'journee', 'soir'}),
        ('Bormes-les-Mimosas', 20, ('we', 'semaine', 'journee'), {'0', '1', '2', '3', '4', '5', '6'}, {'journee'}),
    ):
        ctx = nav.new_context(viewport={'width': 390, 'height': 844})
        page = ctx.new_page()
        erreurs = []
        page.on('pageerror', lambda e: erreurs.append(str(e)))
        accueil(page, lieu, trajet, quand)
        page.goto(BASE + '/reglages')
        jours = set(page.locator('input[name=jours]:checked').evaluate_all('l => l.map(x => x.value)'))
        moments = set(page.locator('input[name=moments]:checked').evaluate_all('l => l.map(x => x.value)'))
        t = page.locator('input[name=trajetMax]:checked').evaluate_all('l => l.map(x => x.value)')
        ok(jours == jours_attendus, f'{lieu} : jours cochés dans les réglages {sorted(jours)} (attendu {sorted(jours_attendus)})')
        ok(moments == moments_attendus, f'{lieu} : moments cochés {sorted(moments)} (attendu {sorted(moments_attendus)})')
        ok(t == [str(trajet)], f'{lieu} : temps de route coché {t} (attendu {trajet})')
        page.goto(BASE + '/')
        trajets = page.locator('.sortie').evaluate_all('l => l.map(x => x.dataset.trajet).filter(Boolean).map(Number)')
        ok(trajets and max(trajets) <= trajet, f'{lieu} : aucune sortie au-delà de {trajet} min ({len(trajets)} sorties, la plus loin à {max(trajets) if trajets else "?"} min)')
        ok(not erreurs, f'{lieu} : aucune erreur JavaScript {erreurs[:2]}')
        ctx.close()

    # Panneau des intérêts (P7) : un profil qui aime l'escalade et l'électro.
    ctx = nav.new_context(viewport={'width': 1440, 'height': 900})
    page = ctx.new_page()
    erreurs = []
    page.on('pageerror', lambda e: erreurs.append(str(e)))
    import json
    import urllib.parse
    profil = {'depart': None, 'commune': '83069', 'interets': ['sport.escalade', 'musique.electro', 'fetes.soirees'], 'passions': [], 'fait': True}
    ctx.add_cookies([{'name': 'aa_var', 'value': urllib.parse.quote(json.dumps(profil)), 'url': BASE}])
    page.goto(BASE + '/')
    we = page.locator('.ag-we .sortie')
    avant = we.evaluate_all('l => l.filter(x => !x.hidden).length')
    total = we.count()
    page.locator('[data-panneau-ouvrir]').click()
    for cle in ('i:sport.escalade', 'i:musique.electro'):
        page.locator(f'[data-interet="{cle}"]').first.click()
        page.wait_for_timeout(150)
        texte = page.locator('[data-p-texte]').inner_text()
        n_total = we.count()
        ok(n_total == total, f'{cle} : aucune sortie retirée ({n_total} sur {total})')
        ok(('Voir les 1 ' not in texte) and (texte.startswith('Voir la sortie') or texte.startswith('Voir les ') or texte.startswith('Aucune')), f'{cle} : bouton accordé « {texte} »')
        page.locator(f'[data-interet="{cle}"]').first.click()
    page.locator('[data-interet="i:musique.electro"]').first.click()
    page.wait_for_timeout(150)
    tetes = page.locator('.ag-we .ag-liste').evaluate_all(
        'ls => ls.map(l => { const c = [...l.querySelectorAll(":scope > .sortie")]; const r = c.filter(x => (x.dataset.pour || "").split("|").includes("i:musique.electro") || (x.dataset.voisin || "").split("|").includes("i:musique.electro")).length; return { r, tete: c.slice(0, r).every(x => (x.dataset.pour || "").split("|").includes("i:musique.electro") || (x.dataset.voisin || "").split("|").includes("i:musique.electro")) }; })')
    ok(all(t['tete'] for t in tetes) and sum(t['r'] for t in tetes) > 0, f'« Électro et DJ » touché : ses sorties en tête de chaque jour ({[t["r"] for t in tetes]} par jour)')
    visibles = we.evaluate_all('l => l.filter(x => !x.hidden).length')
    ok(visibles == avant, f'« Électro et DJ » touché : autant de sorties visibles qu\'avant ({visibles} et {avant})')
    ok(not erreurs, f'panneau : aucune erreur JavaScript {erreurs[:2]}')
    ctx.close()
    nav.close()

print(f'\n{echecs} ÉCHEC(S)' if echecs else '\nTout est bon.')
sys.exit(1 if echecs else 0)
