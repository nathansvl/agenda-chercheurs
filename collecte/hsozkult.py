"""Collecte de H-Soz-Kult (agenda allemand de l'histoire et des sciences humaines, Clio-online e.V., Humboldt-Universität), sans IA.
Rubrique « Termine » : conférences, séminaires, cycles de conférences, colloques, annonces, appels à communications (CFP)
et à candidatures (CFA). Le flux Atom https://www.hsozkult.de/event/rss donne les 150 dernières annonces (environ un mois),
puis chaque annonce nouvelle est lue sur sa page (bloc de métadonnées : organisateur, lieu, ville, pays, format, dates,
date limite, site, langue, type, thèmes).
robots.txt (lu le 30/11/2026) : /event/ est permis à tout robot non listé, sans Crawl-delay ; on lit au plus une page par seconde.
Droits : les annonces portent « Copyright (c) by H-NET, Clio-online and H-Soz-Kult, and the author, all rights reserved ».
On ne reprend donc que des faits (titre, dates, lieu, organisateur, thèmes, lien vers l'annonce), plus les deux premières
phrases du texte comme résumé, recopiées sans modification, et la source est nommée. Le texte complet ne va que dans
texte_source, jamais affiché.
Usage : python collecte/hsozkult.py sortie.json [--deja ids.txt] [--ecartes ids.txt] [--cache fichier.json] [--pages 0]
  --pages N : lit aussi N pages de la liste https://www.hsozkult.de/event/page (20 annonces par page), pour un premier passage.
"""
import html, json, re, sys, time
from poli import Poli, TropDeRequetes, nettoyer, dans_un_an, deux_phrases
from pays_europe import code_pays

BASE = 'https://www.hsozkult.de'
FLUX = BASE + '/event/rss'
LANGUES = {'Deutsch': 'de', 'Englisch': 'en', 'Französisch': 'fr', 'Italienisch': 'it', 'Spanisch': 'es', 'Polnisch': 'pl',
           'Tschechisch': 'cs', 'Russisch': 'ru', 'Ukrainisch': 'uk', 'Niederländisch': 'nl', 'Portugiesisch': 'pt', 'Ungarisch': 'hu',
           'German': 'de', 'English': 'en', 'French': 'fr'}


def arg(nom, defaut=None):
    return sys.argv[sys.argv.index(nom) + 1] if nom in sys.argv else defaut


def texte(s):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', s or ''))).strip()


def iso(d):
    """« 11.12.2026 » vers « 2026-12-11 »."""
    m = re.fullmatch(r'(\d{1,2})\.(\d{1,2})\.(\d{4})', (d or '').strip())
    return f'{m[3]}-{int(m[2]):02d}-{int(m[1]):02d}' if m else None


def resume(corps, titre):
    """Deux premières phrases du premier vrai paragraphe (les annonces commencent souvent par le titre, l'organisateur
    ou le programme). Coupe aux fins de phrase, pas après un ordinal allemand (« 15. bis 17. Jahrhundert »)."""
    lignes = [l.strip() for l in corps.split(chr(10)) if l.strip()]
    for i, l in enumerate(lignes):
        if len(l) >= 80 and l != titre and sum(c.isdigit() for c in l) < len(l) / 8:
            t = ' '.join(lignes[i:i + 4])
            phrases = re.split(r'(?<=[^\d\s][.!?])\s+(?=[A-ZÄÖÜ"„«(])', t)
            r = ' '.join(phrases[:2])
            return r if len(r) <= 400 else r[:400].rsplit(' ', 1)[0] + '…'
    return ''


def genre(prefixe, typ, titre):
    """Préfixe du titre dans le flux (Konf, CFP, Sem...) et champ « Typ » de la page, vers le type d'Aux aguets."""
    p, t = prefixe.lower(), (typ + ' ' + titre).lower()
    if p in ('cfp', 'cfa') or 'call for' in t: return 'appel'
    if re.search(r'sommerschule|summer school|winter school|herbstschule', t): return 'ecole'
    if re.search(r'workshop|werkstatt', t): return 'atelier' if p != 'konf' else 'colloque'
    if p == 'konf' or re.search(r'konferenz|tagung|kongress|symposium|conference', t): return 'colloque'
    if p in ('sem', 'coll') or re.search(r'seminar|kolloquium|colloquium', t): return 'seminaire'
    if re.search(r'ausstellung|exhibition', t): return 'exposition'
    return 'conference'   # Vorl (cycle de conférences), Ank (annonce), Vortrag


def lire_annonce(poli, num, prefixe=''):
    url = f'{BASE}/event/id/event-{num}'
    h, _ = poli.lire(url, conditionnel=False)
    if not h: return None
    titre = re.search(r'<meta property="og:title" content="([^"]*)"', h)
    titre = html.unescape(titre.group(1)).strip() if titre else ''
    champs = {k.strip(): texte(v) for k, v in
              re.findall(r'<div class="col-sm-4">\s*([^<]{1,40}?)\s*</div><div class="col-sm-8">(.*?)</div></div>', h, re.S)}
    meta = {}
    for k, v in re.findall(r'<div class="metaBlockKey">([^<]+)</div>\s*<div>(.*?)</div>', h, re.S):
        meta.setdefault(k.strip(), [x.strip() for x in texte(v).split(' , ') if x.strip()])
    dates = re.findall(r'\d{1,2}\.\d{1,2}\.\d{4}', champs.get('Vom - Bis', ''))
    debut, fin = iso(dates[0]) if dates else None, iso(dates[-1]) if dates else None
    limite = iso(champs.get('Deadline', '').split(' ')[0]) if champs.get('Deadline') else None
    typ = (meta.get('Typ') or [''])[0]
    ty = genre(prefixe, typ, titre)
    if not titre or not (debut or (ty == 'appel' and limite)): return None
    # Texte de l'annonce : onglet principal, sans la fenêtre d'appel aux dons ni le bloc de contact.
    corps = re.search(r'id="transTab_event_main"[^>]*>(.*?)<div id="hfn-item-(?:contact|footer)"', h, re.S)
    corps = nettoyer(corps.group(1)) if corps else ''
    court = re.search(r'<div class="hfn-item-fulltext">(.*?)<div data-track-content', h, re.S)
    court = texte(court.group(1)) if court else ''
    format_ = champs.get('Findet statt', '')
    en_ligne = bool(re.search(r'(?i)digital|online', format_)) and not re.search(r'(?i)hybrid', format_)
    ville, pays_nom = champs.get('Ort', ''), champs.get('Land', '')
    lieu = ', '.join(filter(None, [champs.get('Ausrichter', ''), champs.get('Veranstaltungsort', '')]))
    langue = LANGUES.get((meta.get('Sprach(en) der Veranstaltung') or meta.get('Sprache der Ankündigung') or [''])[0], 'de')
    e = {
        'id': f'hsozkult-{num}', 'titre': titre, 'type': ty, 'date': debut or limite, 'lien': url, 'source_url': url,
        'source': 'hsozkult', 'verifie_par': 'hsozkult', 'lieu': '' if en_ligne else lieu[:200],
        'ville': '' if en_ligne else ville, 'pays': code_pays(pays_nom) if pays_nom else '??', 'en_ligne': en_ligne,
        'intervenants': '', 'resume': resume(corps, titre) or deux_phrases(court), 'langue': langue,
        'disciplines': [x for x in meta.get('Thema') or [] if not x.startswith('Ohne ')][:6], 'themes': [], 'verifie_le': time.strftime('%Y-%m-%d'),
        'texte_source': '\n'.join(filter(None, [typ, titre, champs.get('Vom - Bis', ''), format_,
                                                'Veranstalter: ' + champs['Veranstalter'] if champs.get('Veranstalter') else '',
                                                lieu, ville, pays_nom,
                                                'Deadline: ' + champs['Deadline'] if champs.get('Deadline') else '',
                                                champs.get('Website', ''), ', '.join(meta.get('Epoche(n)', [])),
                                                ', '.join(meta.get('Region(en)', [])), ', '.join(meta.get('Thema', [])),
                                                court, corps]))[:8000],
    }
    if fin and fin != debut: e['date_fin'] = fin
    if limite: e['date_limite'] = limite
    if ty == 'appel' and limite and e['date'] < limite and max(e['date'], fin or '') < time.strftime('%Y-%m-%d'):
        # date du colloque antérieure à aujourd'hui et à la date limite : faute de saisie (« 2026 » pour 2027) ;
        # l'appel est daté de sa date limite, la date écrite reste dans texte_source
        e['date'] = limite; e.pop('date_fin', None)
    if re.search(r'(?i)hybrid', format_):
        e['visio'] = True; e['visio_citation'] = 'Findet statt: ' + format_
    elif en_ligne:
        e['visio'] = True; e['visio_citation'] = 'Findet statt: ' + format_
    if e['pays'] == '??' and en_ligne: e['pays'] = 'DE'   # événement en ligne sans pays : agenda allemand par défaut
    return e


def a_venir(e, aujourdhui):
    if e['type'] == 'appel':
        lim = e.get('date_limite') or ''
        return bool(lim) and dans_un_an(lim, aujourdhui)   # un appel dont la date limite est passée ne sert plus
    return dans_un_an(e['date'], aujourdhui) or (e.get('date_fin') or '') >= aujourdhui >= e['date']


def main():
    debut_chrono = time.time()
    sortie = sys.argv[1]
    deja = set(open(arg('--deja'), encoding='utf-8').read().split()) if arg('--deja') else set()
    poli = Poli(cache=arg('--cache'), delai=1.0)
    aujourdhui = time.strftime('%Y-%m-%d')
    fichier_ecartes = arg('--ecartes')
    resultats, ouvertes, arret = [], 0, ''
    try:
        flux, _ = poli.lire(FLUX, conditionnel=False)
        annonces = []   # (numéro, préfixe du titre)
        for m in re.finditer(r'<title type="html"><!\[CDATA\[(?:([A-Za-z]+):\s*)?.*?</title>.*?/event/id/event-(\d+)', flux or '', re.S):
            annonces.append((m[2], m[1] or ''))
        for n in range(1, int(arg('--pages', '0')) + 1):
            h, _ = poli.lire(f'{BASE}/event/page' + (f'?page={n}' if n > 1 else ''), conditionnel=False)
            if not h: break
            annonces += [(x, '') for x in dict.fromkeys(re.findall(r'href="/event/id/event-(\d+)', h))]
        vus = set()
        for num, prefixe in annonces:
            if num in vus or f'hsozkult-{num}' in deja: continue
            vus.add(num); ouvertes += 1
            try:
                e = lire_annonce(poli, num, prefixe)
            except TropDeRequetes: raise
            except Exception as err:
                print('échec', num, err, file=sys.stderr); continue
            if e and a_venir(e, aujourdhui):
                resultats.append(e)
            elif fichier_ecartes:
                with open(fichier_ecartes, 'a', encoding='utf-8') as f: f.write(f'hsozkult-{num}' + chr(10))
    except TropDeRequetes as err:
        arret = f' Arrêt poli : {err}.'
    poli.garder()
    # « all rights reserved » : on ne garde que les faits et le lien, jamais le texte (choix du 30/11/2026).
    # D8 (22/12/2026) : le texte passe à l'import (texte_faits) le temps d'en tirer les faits pratiques par règles ; jamais en base.
    for e in resultats: e['texte_faits'] = e.get('texte_source', ''); e['resume'] = ''; e['texte_source'] = ''
    json.dump({'evenements': resultats}, open(sortie, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'H-Soz-Kult : {ouvertes} annonces ouvertes, {len(resultats)} événements à venir '
          f'({poli.requetes} requêtes, {time.time() - debut_chrono:.0f} s).{arret}')


if __name__ == '__main__':
    main()
