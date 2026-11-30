"""Collecte de l'agenda du CLACSO (Conseil latino-américain de sciences sociales), sans IA.
Le site publie son agenda par l'API publique de son calendrier (WordPress, The Events Calendar :
/wp-json/tribe/events/v1/events), que robots.txt ne ferme pas (il ne ferme que l'export iCal et certaines
listes). Aucune licence n'est affichée : on ne recopie que des faits (titre, dates, heure, lieu, ville, pays,
format en ligne, prix) avec le lien vers la page d'origine ; la description sert seulement au tri.
Une page de l'API n'est relue que si elle a changé (ETag ou Last-Modified quand le serveur les donne).
Usage : python collecte/clacso.py sortie.json [--deja ids.txt] [--cache fichier.json]
"""
import html, json, re, sys, time, urllib.parse
from poli import Poli, TropDeRequetes, nettoyer, dans_un_an

API = 'https://www.clacso.org/wp-json/tribe/events/v1/events?'
PAYS_ES = {'Argentina': 'AR', 'Bolivia': 'BO', 'Brasil': 'BR', 'Brazil': 'BR', 'Chile': 'CL', 'Colombia': 'CO', 'Costa Rica': 'CR', 'Cuba': 'CU',
           'Ecuador': 'EC', 'El Salvador': 'SV', 'España': 'ES', 'Spain': 'ES', 'Guatemala': 'GT', 'Honduras': 'HN', 'México': 'MX', 'Mexico': 'MX',
           'Nicaragua': 'NI', 'Panamá': 'PA', 'Panama': 'PA', 'Paraguay': 'PY', 'Perú': 'PE', 'Peru': 'PE', 'Puerto Rico': 'PR',
           'República Dominicana': 'DO', 'Dominican Republic': 'DO', 'Uruguay': 'UY', 'Venezuela': 'VE', 'Haití': 'HT', 'Haiti': 'HT',
           'Estados Unidos': 'US', 'United States': 'US', 'Francia': 'FR', 'France': 'FR', 'Portugal': 'PT', 'Italia': 'IT', 'Alemania': 'DE',
           'Canadá': 'CA', 'Canada': 'CA', 'Jamaica': 'JM', 'Trinidad y Tobago': 'TT'}


def arg(nom, defaut=None):
    return sys.argv[sys.argv.index(nom) + 1] if nom in sys.argv else defaut


def type_de(titre, cats):
    t = (titre + ' ' + ' '.join(cats)).lower()
    if re.search(r'congreso|coloquio|jornadas?|simposio|encuentro internacional|conferencia internacional|bienal', t): return 'colloque'
    if re.search(r'seminario|seminar', t): return 'seminaire'
    if re.search(r'convocatoria|call for', t): return 'appel'
    if re.search(r'curso|escuela|diplomado|taller', t): return 'ecole'
    if re.search(r'presentaci[óo]n del libro|presentaci[óo]n de libro|conversatorio|di[áa]logo|mesa redonda|encuentro|foro', t): return 'rencontre'
    return 'conference'


def main():
    sortie = sys.argv[1]
    deja = set(open(arg('--deja')).read().split()) if arg('--deja') else set()
    poli = Poli(cache=arg('--cache'))
    aujourdhui = time.strftime('%Y-%m-%d')
    a = time.strptime(aujourdhui, '%Y-%m-%d')
    fin = f'{a.tm_year + 1}-{aujourdhui[5:]}'
    resultats, page, pages, vus = [], 1, 1, 0
    # 30/11/2026 (C8) : sur 429 ou 503, arrêt poli ; les activités déjà lues sont gardées et écrites.
    arret = ''
    try:
        while page <= pages and page <= 40:
            url = API + urllib.parse.urlencode({'start_date': aujourdhui, 'end_date': fin + ' 23:59:59', 'per_page': 50, 'page': page})
            d, change = poli.lire_json(url)
            if d is None and not change:
                print('page', page, 'inchangée depuis le dernier passage'); page += 1; continue
            if not d: break
            pages = d.get('total_pages', 1)
            for e in d.get('events', []):
                vus += 1
                # Un cycle a une entrée par séance (adresse « /actividad/<nom>/<date>/ ») : on les réunit sous le nom de l'activité.
                slug = re.sub(r'/\d{4}-\d{2}-\d{2}/?$', '', e['url'].rstrip('/')).rsplit('/', 1)[-1]
                ident = f'clacso-{slug}'[:120]
                if ident in deja: continue
                date = e['start_date'][:10]
                if not dans_un_an(date, aujourdhui) or e.get('status') != 'publish': continue
                titre = html.unescape(e['title']).strip()
                cats = [html.unescape(c['name']) for c in e.get('categories', [])]
                v = e.get('venue') if isinstance(e.get('venue'), dict) else {}
                virtuel = bool(e.get('is_virtual')) or bool(re.search(r'(?i)\bwebinar|virtual|en l[íi]nea|online', titre + ' ' + (v.get('venue') or '')))
                ville = (v.get('city') or '').strip()
                pays_nom = (v.get('country') or '').strip()
                lieu = ', '.join(x for x in [html.unescape(v.get('venue') or ''), html.unescape(v.get('address') or '')] if x.strip())
                heure = '' if e.get('all_day') else e['start_date'][11:16]
                heure_fin = '' if e.get('all_day') else e['end_date'][11:16]
                r = {
                    'id': ident, 'titre': titre, 'type': type_de(titre, cats), 'date': date, 'lien': re.sub(r'\d{4}-\d{2}-\d{2}/?$', '', e['url']), 'source_url': e['url'],
                    'source': 'clacso', 'verifie_par': 'clacso', 'lieu': '' if virtuel and not ville else lieu,
                    'ville': '' if virtuel and not ville else ville, 'pays': PAYS_ES.get(pays_nom, '??' if pays_nom else ''),
                    'en_ligne': virtuel and not ville, 'langue': 'es', 'resume': '', 'heure': heure, 'fin': heure_fin,
                    'themes': [html.unescape(t['name']) for t in e.get('tags', [])][:8], 'verifie_le': aujourdhui,
                    'texte_source': '\n'.join(filter(None, [titre, f"{e['start_date']} - {e['end_date']} ({e.get('timezone', '')})", lieu, ville, pays_nom,
                                                            'Costo: ' + e['cost'] if e.get('cost') else '', ', '.join(cats), nettoyer(e.get('description') or '')]))[:8000],
                }
                if not r['pays']: r['pays'] = '??'
                if e['end_date'][:10] != date: r['date_fin'] = e['end_date'][:10]
                if e.get('cost'):
                    r['prix'] = html.unescape(e['cost'])[:200]
                    if re.fullmatch(r'(?i)\s*(gratuito|gratis|libre y gratuito|entrada libre( y gratuita)?|free)\s*', r['prix']): r['gratuit'] = True
                resultats.append(r)
            page += 1
    except TropDeRequetes as err:
        arret = f' Arrêt poli : {err}.'
    # Réunion des séances d'un même cycle : première date, dernière date et liste des séances réelles (le calendrier
    # ne montre que ces jours-là). Une activité de plusieurs jours répétée (un cours par semestre) n'est pas fusionnée :
    # on garde sa prochaine session telle quelle.
    par_id = {}
    for r in sorted(resultats, key=lambda x: x['date']):
        if r['id'] not in par_id: par_id[r['id']] = r; continue
        g = par_id[r['id']]
        if g.get('date_fin') and 'seances' not in g or r.get('date_fin'): continue
        g.setdefault('seances', [g['date']]).append(r['date'])
    for g in par_id.values():
        if 'seances' in g:
            g['seances'] = sorted(set(g['seances']))
            g['date'], g['date_fin'] = g['seances'][0], g['seances'][-1]
    resultats = list(par_id.values())
    poli.garder()
    json.dump({'evenements': resultats}, open(sortie, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'CLACSO : {vus} activités lues du {aujourdhui} au {fin}, {len(resultats)} nouvelles ({poli.requetes} requêtes, {poli.inchangees} pages inchangées).{arret}')


if __name__ == '__main__':
    main()
