"""D8 (22/12/2026) : relecture des pages des sources sans texte (collecte/relire-pages.py, agendas_france.texte_page).
Lancer : python tests/faits_pages_test.py
"""
import importlib.util, os, sys

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(ICI, '..', 'collecte'))
import agendas_france as AF   # noqa: E402
import robots_rfc   # noqa: E402

spec = importlib.util.spec_from_file_location('relire_pages', os.path.join(ICI, '..', 'collecte', 'relire-pages.py'))
RP = importlib.util.module_from_spec(spec); spec.loader.exec_module(RP)

echecs = 0
def ok(cond, quoi, vu=None):
    global echecs
    if not cond: echecs += 1
    print(('ok    ' if cond else 'ÉCHEC ') + quoi + ('' if cond or vu is None else f' => {vu!r}'))

# Le menu (« Inscription », « Tarifs ») n'est pas un fait de l'événement : seul le contenu principal est lu.
page = ('<html><body><header>Inscription newsletter</header><nav><a href="/tarifs">Tarifs</a> <a href="/inscription">Inscription</a></nav>'
        '<main><h1>Séminaire d’histoire</h1><p>' + 'Présentation du séminaire. ' * 12 + '</p><p>Entrée libre et gratuite.</p>'
        '<p>Lien Zoom : <a href="https://zoom.us/j/123456">rejoindre</a></p></main><footer>Mentions légales</footer></body></html>')
t = AF.texte_page(page)
ok('Tarifs' not in t and 'newsletter' not in t and 'Mentions' not in t, 'menu, en-tête et pied retirés', t[:120])
ok('\nEntrée libre et gratuite.' in t, 'une ligne par paragraphe', t)
ok('https://zoom.us/j/123456' in t, 'l’adresse des liens est gardée (visio, inscription)', t)
# Sans main ni article, toute la page sauf les menus.
t = AF.texte_page('<body><nav>Menu</nav><div>Colloque le 3 mars 2027 à 14 h</div></body>')
ok(t == 'Colloque le 3 mars 2027 à 14 h', 'page sans main', t)

# Politesse : robot annoncé, au moins 2 s entre deux pages d'un site, Crawl-delay plus long respecté, groupe AuxAguetsBot.
ok(RP.UA == 'AuxAguetsBot/1.0 (+https://auxaguets.org)', 'robot annoncé')
r = robots_rfc.Robots('User-agent: *\nDisallow: /\n\nUser-agent: AuxAguetsBot\nDisallow: /prive/\nCrawl-delay: 5\n', RP.JETON)
ok(r.permis('https://x.fr/agenda/1') and not r.permis('https://x.fr/prive/a'), 'groupe AuxAguetsBot appliqué plutôt que « * »')
class Faux:   # Site sans réseau
    pass
s = Faux(); s.robots = r; s.pause = max(RP.DELAI_MIN, r.delai or 0)
ok(s.pause == 5, 'Crawl-delay de 5 s respecté', s.pause)
r = robots_rfc.Robots('User-agent: *\nDisallow: /*/print$\n', RP.JETON)
ok(not r.permis('https://x.fr/evt/12/print') and r.permis('https://x.fr/evt/12/print/x'), 'jokers « * » et « $ »')
ok(RP.DELAI_MIN >= 2, 'au moins 2 s entre deux pages')
ok(RP.BLOQUE.search('<div class="g-recaptcha">') is not None, 'page de captcha reconnue (sautée, jamais forcée)')

print(f'\n{echecs} échec(s)' if echecs else '\nTout est bon.')
sys.exit(1 if echecs else 0)
