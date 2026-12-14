"""Accueil et panneau du Var dans un vrai navigateur (10/12/2026, P2 et P7 de la passe 2 à l'aveugle).

Contrôles : (0) la question 2 (mur d'intérêts, 14/12/2026) refuse Continuer sous cinq intérêts précis ; (1) l'accueil pas à pas propose le temps de route sur l'écran du lieu de départ, sans écran de plus ; (2) les
jours et moments cochés à la question 4 (week-end et mercredi, journée et soirée en semaine, journée le week-end ; puis
week-end et semaine, soirée en semaine seulement) se
retrouvent cochés dans les réglages, avec le temps de route ; (3) l'agenda ne montre aucune sortie au-delà du temps choisi
(trajet connu) ; (4) toucher un intérêt dans le panneau ne cache aucune sortie et met en tête celles qui y répondent ;
(5) « Voir la sortie » / « Voir les N sorties » accordé ; (6) « Tout passer » (14/12/2026) s'arrête sur le mur
sous cinq intérêts précis, sans rien enregistrer, puis part avec les choix du mur ; (7) sans script, le serveur refuse un
accueil sous cinq avec un message clair ; (8) /bienvenue?completer=1 garde son mur et son Enregistrer ; à 390 et 1440 px ;
aucune erreur JavaScript.
Usage : python tests/var-accueil-navigateur.py [port]   (serveur lancé, hôte var.localhost ; code de sortie 1 au moindre écart)
"""
import json
import sys
import urllib.parse

from playwright.sync_api import sync_playwright

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 4801
BASE = f'http://var.localhost:{PORT}'
echecs = 0


def lire_profil(v):
    # Le cookie aa_var est encodé deux fois (encodeURIComponent, puis Astro).
    while v and not v.startswith('{'):
        v = urllib.parse.unquote(v)
    return json.loads(v)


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
    # (6) à (8) : minimum de cinq intérêts précis, aux deux largeurs.
    for largeur, hauteur in ((390, 844), (1440, 900)):
        ctx = nav.new_context(viewport={'width': largeur, 'height': hauteur})
        page = ctx.new_page()
        erreurs = []
        page.on('pageerror', lambda e: erreurs.append(str(e)))
        page.goto(BASE + '/bienvenue')
        page.locator('[data-passer-tout] button').click()
        page.wait_for_timeout(400)
        q1 = page.locator('.bv-q[data-etape="1"]')
        message = q1.locator('[data-mi-message]').inner_text()
        ok(page.url.endswith('/bienvenue') and q1.is_visible() and 'passées' in message, f'{largeur} px : « Tout passer » s\'arrête sur le mur et le dit')
        ok(not any(c['name'] == 'aa_var' for c in ctx.cookies()), f'{largeur} px : rien d\'enregistré sous cinq')
        bouton = q1.locator('[data-mi-continuer]')
        ok(bouton.inner_text().strip() == 'Voir mes sorties' and bouton.get_attribute('aria-disabled') == 'true', f'{largeur} px : bouton « Voir mes sorties », refusé sous cinq')
        while page.evaluate('VarMurEtat.nombre()') < 5:
            q1.locator('.mi-mur > .mi-prop[data-code][aria-pressed=false]').first.click()
        bouton.click()
        page.wait_for_load_state('networkidle')
        cookie = next((c for c in ctx.cookies() if c['name'] == 'aa_var'), None)
        profil = lire_profil(cookie['value']) if cookie else {}
        ok(urllib.parse.urlparse(page.url).path == '/' and profil.get('fait') and len(profil.get('interets', [])) + len(profil.get('passions', [])) >= 5,
           f'{largeur} px : cinq atteints, « Tout passer » enregistre le profil avec ses intérêts ({len(profil.get("interets", []))} codes)')
        ok(page.locator('[data-completer]').count() == 0, f'{largeur} px : pas d\'invitation à compléter après')
        # Cinq choisis puis « Tout passer » : part tout de suite.
        ctx.clear_cookies()
        page.goto(BASE + '/bienvenue')
        page.locator('.bv-q[data-etape="0"] [data-passer]').click()
        q1 = page.locator('.bv-q[data-etape="1"]')
        while page.evaluate('VarMurEtat.nombre()') < 5:
            q1.locator('.mi-mur > .mi-prop[data-code][aria-pressed=false]').first.click()
        page.locator('[data-passer-tout] button').click()
        page.wait_for_load_state('networkidle')
        ok(urllib.parse.urlparse(page.url).path == '/', f'{largeur} px : cinq choisis, « Tout passer » mène à l\'agenda')
        # (8) Compléter : un ancien profil à grands domaines.
        ctx.clear_cookies()
        ancien = {'commune': '83069', 'interets': ['musique', 'mer'], 'passions': ['Brassens'], 'fait': True}
        ctx.add_cookies([{'name': 'aa_var', 'value': urllib.parse.quote(json.dumps(ancien)), 'url': BASE}])
        page.goto(BASE + '/')
        ok(page.locator('[data-completer] a[href="/bienvenue?completer=1"]').count() == 1, f'{largeur} px : encart « Compléter mes intérêts » présent')
        page.goto(BASE + '/bienvenue?completer=1')
        enr = page.locator('[data-mi-continuer]')
        ok(enr.inner_text().strip() == 'Enregistrer' and enr.get_attribute('aria-disabled') == 'true' and page.locator('[data-passer-tout]').count() == 0, f'{largeur} px : compléter, mur seul, Enregistrer refusé sous cinq')
        while page.evaluate('VarMurEtat.nombre()') < 5:
            page.locator('.mi-mur > .mi-prop[data-code][aria-pressed=false]').first.click()
        enr.click()
        page.wait_for_load_state('networkidle')
        cookie = next((c for c in ctx.cookies() if c['name'] == 'aa_var'), None)
        profil = lire_profil(cookie['value']) if cookie else {}
        ok(urllib.parse.urlparse(page.url).path == '/' and 'Brassens' in profil.get('passions', []) and page.locator('[data-completer]').count() == 0, f'{largeur} px : compléter enregistre, l\'encart disparaît')
        ok(not erreurs, f'{largeur} px : aucune erreur JavaScript {erreurs[:2]}')
        ctx.close()
        # (7) Sans script : le serveur refuse sous cinq, avec un message clair, et accepte à cinq.
        ctx = nav.new_context(viewport={'width': largeur, 'height': hauteur}, java_script_enabled=False)
        page = ctx.new_page()
        page.goto(BASE + '/bienvenue')
        page.locator('#mi-texte').fill('jazz, vigne')
        page.locator('[data-voir]').click()
        page.wait_for_load_state('networkidle')
        err = page.locator('[data-erreur-interets]')
        ok(err.count() == 1 and err.is_visible() and 'il en manque encore 3' in err.inner_text() and not any(c['name'] == 'aa_var' for c in ctx.cookies()),
           f'{largeur} px sans script : refusé sous cinq, message visible, rien d\'enregistré')
        page.locator('#mi-texte').fill('Brassens, kitesurf, oiseaux')
        page.locator('[data-voir]').click()
        page.wait_for_load_state('networkidle')
        ok(urllib.parse.urlparse(page.url).path == '/', f'{largeur} px sans script : accepté à cinq (les deux premiers gardés)')
        ctx.close()

    # 14/12/2026 (C6 de la passe 3) : un créneau pour la semaine (sem-...) et un pour le week-end (we-...).
    for lieu, trajet, quand, jours_attendus, moments_attendus, we_attendus in (
        ('Le Lavandou', 45, ('we', 'mer', 'sem-journee', 'sem-soir', 'we-journee'), {'0', '3', '6'}, {'journee', 'soir'}, {'journee'}),
        ('Bormes-les-Mimosas', 20, ('we', 'semaine', 'sem-soir'), {'0', '1', '2', '3', '4', '5', '6'}, {'soir'}, set()),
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
        ok(moments == moments_attendus, f'{lieu} : moments de la semaine cochés {sorted(moments)} (attendu {sorted(moments_attendus)})')
        we = set(page.locator('input[name=moments_we]:checked').evaluate_all('l => l.map(x => x.value)'))
        ok(we == we_attendus, f'{lieu} : moments du week-end cochés {sorted(we)} (attendu {sorted(we_attendus)})')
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
