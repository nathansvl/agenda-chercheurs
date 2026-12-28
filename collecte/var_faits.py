"""Faits des sorties du Var déjà en base, relus à la source sans attendre la collecte suivante (V3, 28/12/2026).

Les mêmes règles que la collecte (une seule copie) : tarifs et séances de Châteauvallon-Liberté (culture/c29_chateauvallon.py,
tarifs et _fiche), séances de chaque jour des Cinémas Olbia (culture/c37_olbia.py, seances), jours de la semaine des
rendez-vous DATAtourisme (var_collecte.py, jours_semaine_dt, sous Licence Ouverte). Lecture polie : robots.txt (RFC 9309) et
délais du socle (culture/commun.py, Web) ; l'API DATAtourisme avec la clé du projet, 10 requêtes par seconde au plus.
Rien n'est deviné : un fait absent de la page reste absent (la fiche dit « non indiqué »).

Usage : python collecte/var_faits.py <fiches.json> <faits.jsonl> [--cache f]
  fiches.json : [{id, source, lien}] (collecte/var-faits.mjs liste) ; faits.jsonl : {id, faits} une ligne par fiche,
  écrit ensuite en base par collecte/var-faits.mjs ecrire (sauvegarde et retour arrière avant toute écriture).
"""
import json
import os
import sys
import urllib.parse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from culture import commun as cc  # noqa: E402
from culture import c29_chateauvallon as c29  # noqa: E402
from culture import c37_olbia as c37  # noqa: E402
import var_collecte as vc  # noqa: E402


def main():
    entree, sortie = sys.argv[1], sys.argv[2]
    cache = sys.argv[sys.argv.index('--cache') + 1] if '--cache' in sys.argv else None
    fiches = json.load(open(entree, encoding='utf-8'))
    web = cc.Web(cache)
    out = []
    # DATAtourisme : une seule liste (même requête que la collecte), jours par uuid.
    dt_ids = {f['id'][len('var-dt-'):] for f in fiches if f['source'] == 'datatourisme'}
    jours_dt = {}
    cle = os.environ.get('DATATOURISME_API_KEY', '')
    if dt_ids and cle:
        q = urllib.parse.urlencode({'geo_distance': f'{vc.CENTRE[0]},{vc.CENTRE[1]},60km', 'page_size': 100, 'lang': 'fr',
                                    'filters': f'takesPlaceAt.endDate[gte]={vc.AUJ.isoformat()}', 'fields': 'uuid,takesPlaceAt'})
        url, pages = 'https://api.datatourisme.fr/v1/entertainmentAndEvent?' + q, 0
        while url and pages < 30:
            corps = web.get(url, {'X-API-Key': cle, 'Accept': 'application/json'}, garder=False, delai_min=0.25)
            pages += 1
            if corps is None:
                break
            j = json.loads(corps)
            for o in j.get('objects', []):
                if o.get('uuid') in dt_ids:
                    cles = {str(d.get('key', '')) for p in o.get('takesPlaceAt') or [] for d in p.get('appliesOnDay') or [] if isinstance(d, dict)}
                    js = vc.jours_semaine_dt(cles)
                    if js:
                        jours_dt[o['uuid']] = js
            url = (j.get('meta') or {}).get('next')
        cc.journal(f'DATAtourisme : {pages} pages, {len(jours_dt)} rendez-vous avec leurs jours')
    for f in fiches:
        faits = {}
        if f['source'] == 'datatourisme':
            js = jours_dt.get(f['id'][len('var-dt-'):])
            if js:
                faits['jours_semaine'] = js
        elif f['source'] == 'culture-c37' and f['lien'].startswith(c37.BASE):
            page = c37.lire(web, f['lien'])
            h = {d.isoformat(): sorted(set(x)) for d, x in c37.seances(page).items() if d >= cc.AUJ}
            if h:
                faits['horaires'] = h
        elif f['source'] == 'culture-c29' and f['lien'].startswith(c29.SITE):
            page = web.get(f['lien'])
            prix, gratuit = c29.tarifs(page)
            if prix:
                faits['prix'], faits['gratuit'] = prix, gratuit
            heures = {d: h for d, h in c29._fiche(page)['dates'] if h and d >= cc.AUJ}
            if len(heures) > 1:
                faits['horaires'] = {d.isoformat(): [h] for d, h in heures.items()}
        if faits:
            out.append({'id': f['id'], 'faits': faits})
    web.sauver()
    with open(sortie, 'w', encoding='utf-8') as s:
        for o in out:
            s.write(json.dumps(o, ensure_ascii=False) + '\n')
    cc.journal(f'{len(fiches)} fiches, {len(out)} avec des faits ; robots.txt : {len(web.bloques)} adresses interdites')


if __name__ == '__main__':
    main()
