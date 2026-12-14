"""Collecte culture des chercheurs (15/12/2026) : ciné-débats, cinémas, festivals, expositions des musées, scènes qui
travaillent avec la recherche. Sources et règles : collecte/culture/__init__.py et collecte/culture/commun.py.

Usage : python collecte/culture_collecte.py sortie.json [--cache cache-http/culture.json] [--minutes 25] [--codes C01,C02]
        [--espace chercheurs|var]
  --espace var : lit les sources du Var au format des chercheurs (contrôle à blanc seulement ; la collecte du Var passe par
  collecte/var_collecte.py, source « cult »).
Puis : node collecte/importer-json.mjs sortie.json --doublons cache-http/doublons.txt
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import culture  # noqa: E402
from culture import commun  # noqa: E402


def main():
    a = sys.argv[1:]
    if not a:
        print(__doc__)
        sys.exit(1)

    def opt(n, d=None):
        return a[a.index(n) + 1] if n in a else d
    codes = [x.strip().upper() for x in (opt('--codes') or '').split(',') if x.strip()] or None
    web = commun.Web(opt('--cache'), budget_s=float(opt('--minutes', '0')) * 60)
    evs, notes = culture.lire(web, commun.journal, opt('--espace', 'chercheurs'), codes)
    web.sauver()
    json.dump({'evenements': evs, 'notes': notes, 'bloques': web.bloques, 'requetes': web.requetes},
              open(a[0], 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    commun.journal(f'{len(evs)} événements écrits dans {a[0]} ({web.requetes} requêtes, {len(web.bloques)} pages refusées)')


if __name__ == '__main__':
    main()
