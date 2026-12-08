"""Lecture d'un robots.txt selon la RFC 9309 (08/12/2026, étape V3 des sorties du Var).

Pourquoi pas urllib.robotparser : il compare les chemins par simple préfixe, sans les jokers « * » et « $ », et il ne
fusionne pas deux groupes qui nomment le même robot. Mesuré sur cuers.fr : « Disallow: /*/page/ » y est lu comme un
préfixe littéral (donc rien d'interdit), et « Disallow: /? » interdisait tout le site.

Règles appliquées (RFC 9309, section 2) :
- on prend le ou les groupes dont le User-agent correspond au jeton du robot (insensible à la casse), sinon ceux de « * » ;
  plusieurs groupes du même nom sont fusionnés ;
- la règle la plus longue (en caractères) qui correspond l'emporte ; à égalité, Allow l'emporte ;
- « * » vaut n'importe quelle suite de caractères, « $ » ancre la fin ;
- 4xx (sauf 429) : rien d'interdit ; 5xx ou réseau : tout interdit (prudence) ;
- Crawl-delay n'est pas dans la RFC mais il est respecté quand il est donné.
"""
import re
import urllib.error
import urllib.parse
import urllib.request


def _motif(chemin: str):
    fin = chemin.endswith('$')
    corps = chemin[:-1] if fin else chemin
    rx = ''.join('.*' if ch == '*' else re.escape(ch) for ch in corps)
    return re.compile('^' + rx + ('$' if fin else ''))


class Robots:
    def __init__(self, texte: str | None, jeton: str, tout_interdit: bool = False):
        self.tout_interdit = tout_interdit
        self.regles: list[tuple[int, bool, re.Pattern]] = []
        self.delai: float | None = None
        self.texte = texte or ''
        if texte:
            self._lire(texte, jeton.lower())

    def _lire(self, texte: str, jeton: str):
        groupes = []  # (agents, lignes)
        agents, lignes, dans_regles = [], [], False
        for brute in texte.splitlines():
            ligne = brute.split('#', 1)[0].strip()
            if ':' not in ligne:
                continue
            cle, val = ligne.split(':', 1)
            cle, val = cle.strip().lower(), val.strip()
            if cle == 'user-agent':
                if dans_regles:
                    groupes.append((agents, lignes))
                    agents, lignes, dans_regles = [], [], False
                agents.append(val.lower())
            elif cle in ('allow', 'disallow', 'crawl-delay'):
                dans_regles = True
                lignes.append((cle, val))
        if agents:
            groupes.append((agents, lignes))
        nommes = [l for a, l in groupes if any(x != '*' and x and x in jeton for x in a)]
        choisis = nommes or [l for a, l in groupes if '*' in a]
        for lignes in choisis:
            for cle, val in lignes:
                if cle == 'crawl-delay':
                    try:
                        self.delai = max(self.delai or 0, float(val))
                    except ValueError:
                        pass
                elif val:  # « Disallow: » vide ne dit rien
                    self.regles.append((len(val), cle == 'allow', _motif(val)))

    def permis(self, url: str) -> bool:
        if self.tout_interdit:
            return False
        p = urllib.parse.urlsplit(url)
        chemin = (p.path or '/') + (('?' + p.query) if p.query else '')
        meilleur = None
        for lg, allow, rx in self.regles:
            if rx.match(chemin):
                if meilleur is None or lg > meilleur[0] or (lg == meilleur[0] and allow):
                    meilleur = (lg, allow)
        return True if meilleur is None else meilleur[1]


def charger(origine: str, ua: str, jeton: str, timeout: int = 20) -> Robots:
    """origine : « https://www.exemple.fr ». Renvoie un Robots (jamais d'exception)."""
    url = origine.rstrip('/') + '/robots.txt'
    req = urllib.request.Request(url, headers={'User-Agent': ua})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            brut = r.read(500_000)
            ctype = r.headers.get('Content-Type', '')
            texte = brut.decode('utf-8', 'replace')
            # Une page HTML servie à la place (404 déguisé, comme api.datatourisme.fr) ne contient aucune règle.
            if 'html' in ctype.lower() and '<html' in texte[:2000].lower():
                return Robots(None, jeton)
            return Robots(texte, jeton)
    except urllib.error.HTTPError as e:
        if e.code == 429 or e.code >= 500:
            return Robots(None, jeton, tout_interdit=True)
        return Robots(None, jeton)
    except Exception:
        return Robots(None, jeton, tout_interdit=True)


if __name__ == '__main__':
    # Contrôles rapides (python collecte/robots_rfc.py)
    r = Robots('User-agent: *\nDisallow: /*/page/\nDisallow: /?\nCrawl-delay: 10\n', 'auxaguetsbot')
    assert r.permis('https://x.fr/evenements/') and not r.permis('https://x.fr/evenements/page/2/')
    assert not r.permis('https://x.fr/?s=a') and r.permis('https://x.fr/') and r.delai == 10
    r = Robots('User-agent: *\nDisallow: /\n', 'auxaguetsbot')
    assert not r.permis('https://x.fr/agenda')
    r = Robots('User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /\nDisallow: /wp-admin/\nAllow: /wp-admin/admin-ajax.php\n', 'auxaguetsbot')
    assert r.permis('https://x.fr/agenda') and not r.permis('https://x.fr/wp-admin/x') and r.permis('https://x.fr/wp-admin/admin-ajax.php')
    r = Robots('User-agent: *\nCrawl-delay: 20\n\nUser-agent: *\nDisallow: /wp-login\n', 'auxaguetsbot')
    assert r.delai == 20 and not r.permis('https://x.fr/wp-login.php')
    r = Robots('User-agent: *\nDisallow: /*.pdf$\n', 'auxaguetsbot')
    assert not r.permis('https://x.fr/a.pdf') and r.permis('https://x.fr/a.pdf?x=1')
    print('robots_rfc : contrôles OK')
