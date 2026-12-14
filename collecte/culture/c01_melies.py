"""C01 Cinéma Le Méliès, Saint-Étienne (deux salles : Saint-François et Jean Jaurès).

Relu le 15/12/2026 : robots.txt (Yoast) n'interdit rien d'utile (seulement /wp-content/uploads/wpforms/), aucun robot d'IA
nommé, aucune condition d'usage publiée. API WordPress ouverte : The Events Calendar (/wp-json/tribe/events/v1/events) pour
les ciné-débats, ciné-rencontres, ciné-clubs et avant-premières. Les séances ordinaires ne sont pas exposées (billetterie
externe) : seuls les événements sont repris, chacun comme ciné-débat à part (date et heure uniques).
Synopsis : texte de la description de l'événement (présentation de la rencontre et du film), pour le tri seulement.
"""
import re

from . import commun as c

CODE = 'C01'
API = 'https://www.lemelies.com/wp-json/tribe/events/v1/events?per_page=50&start_date={jour}'
DEBAT = re.compile(r'rencontre|d[ée]bat|discussion|[ée]change|en pr[ée]sence|invit[ée]|conf[ée]rence|avant-premi|cin[ée]-club|'
                   r'pr[ée]sent[ée] par|suivi[e]? d', re.I)


def intervenants_de(texte):
    """« rencontre avec Marie Dupont, historienne » : noms propres cités après « avec » ou « en présence de »."""
    m = re.search(r'(?:rencontre|d[ée]bat|discussion|[ée]change)\s+avec\s+([^.\n]{3,140})|en pr[ée]sence de\s+([^.\n]{3,140})', texte, re.I)
    if not m:
        return ''
    s = (m.group(1) or m.group(2)).strip(' ,;:')
    # Seulement si un nom propre (deux mots à majuscule) est cité : « la réalisatrice » seule ne nomme personne.
    return s[:160] if re.search(r'\b[A-ZÉÈ][a-zéèëïç\-]+\s+[A-ZÉÈ][\w\-]+', s) else ''


def collecter(web, journal):
    ia = web.ia_permise('https://www.lemelies.com/')
    url, vus, sortie = API.format(jour=c.AUJ.isoformat()), 0, []
    for _ in range(10):
        j = web.json(url, garder=False)
        if not j:
            break
        for x in j.get('events', []):
            vus += 1
            v = x.get('venue') if isinstance(x.get('venue'), dict) else {}
            jour = c.date_iso(x.get('start_date'))
            heure = x.get('start_date', '')[11:16]
            desc = c.texte(x.get('description', ''))
            titre = c.ligne(x.get('title', ''))
            film = re.search(r'//\s*(.+)$', titre)
            e = c.debat(CODE, titre, jour, x.get('url'), lieu=', '.join(s for s in [v.get('venue', ''), v.get('address', '')] if s),
                        ville='Saint-Étienne', heure='' if heure == '00:00' else heure, synopsis=desc, ia=ia,
                        intervenants=intervenants_de(desc), ident=x.get('slug') or titre,
                        film_titre=film.group(1).strip() if film else '')
            if e:
                sortie.append(e)
        url = j.get('next_rest_url')
        if not url:
            break
    journal(f'  {CODE} Méliès : {vus} événements lus, {len(sortie)} à venir')
    return sortie
